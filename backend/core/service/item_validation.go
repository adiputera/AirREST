package service

import (
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"math"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/adiputera/airrest-backend/core/domain"
)

var (
	ErrInvalidItemPayload = errors.New("invalid item payload")
)

type ItemValidationError struct {
	Field   string
	Message string
}

func (e *ItemValidationError) Error() string {
	if e.Field != "" {
		return fmt.Sprintf("invalid %s: %s", e.Field, e.Message)
	}
	return e.Message
}

func (e *ItemValidationError) Unwrap() error {
	return ErrInvalidItemPayload
}

func newValidationError(field, message string) error {
	return &ItemValidationError{
		Field:   field,
		Message: message,
	}
}

const (
	MaxDescriptionBytes = 64 * 1024
)

var (
	dangerousHTMLTagRe = regexp.MustCompile(`(?i)<\s*/?\s*(?:script|iframe|object|embed|applet|svg|math|style|link|meta|base|form|input|button|textarea|select|img|audio|video|source|frameset|frame|portal|template|noscript|body|head|html)(?:[\s/>]|$)`)
	dangerousEventAttrRe = regexp.MustCompile(`(?i)<[a-z][a-z0-9:-]*[^>]*[\s/](?:on[a-z]{2,}|srcdoc)\s*=`)
	dangerousURISchemeRe = regexp.MustCompile(`(?i)(?:^|[\s("'<\[=])(?:java|vb)script\s*:`)
	dangerousDataURIRe   = regexp.MustCompile(`(?i)(?:^|[\s("'<\[=])data\s*:\s*(?:text/html|image/svg\+xml|application/xhtml\+xml|text/javascript|application/javascript)`)
)

func stripASCIIControlChars(input string) string {
	var b strings.Builder
	b.Grow(len(input))
	for i := 0; i < len(input); i++ {
		c := input[i]
		if c < 0x20 || c == 0x7f {
			continue
		}
		b.WriteByte(c)
	}
	return b.String()
}

func containsDangerousDescriptionPayload(candidate string) (bool, string) {
	if dangerousHTMLTagRe.MatchString(candidate) {
		return true, "description must not contain dangerous HTML or script tags"
	}
	if dangerousEventAttrRe.MatchString(candidate) {
		return true, "description must not contain inline HTML event handlers"
	}
	// Check both original and control-character-stripped strings so obfuscations like java\tscript: are caught.
	if dangerousURISchemeRe.MatchString(candidate) || dangerousURISchemeRe.MatchString(stripASCIIControlChars(candidate)) {
		return true, "description must not contain javascript: or vbscript: URIs"
	}
	if dangerousDataURIRe.MatchString(candidate) || dangerousDataURIRe.MatchString(stripASCIIControlChars(candidate)) {
		return true, "description must not contain executable data: URIs"
	}
	return false, ""
}

// ValidateDescription validates collection and item Markdown descriptions against UTF-8 validity,
// NUL bytes, max byte length (64 KiB), and dangerous HTML/XSS payloads, normalizing CRLF/CR to LF.
func ValidateDescription(desc *string) error {
	if desc == nil {
		return nil
	}
	raw := *desc
	if !utf8.ValidString(raw) {
		return newValidationError("description", "description contains invalid UTF-8")
	}
	if strings.ContainsRune(raw, '\x00') {
		return newValidationError("description", "description must not contain NUL bytes")
	}
	normalized := strings.ReplaceAll(raw, "\r\n", "\n")
	normalized = strings.ReplaceAll(normalized, "\r", "\n")
	if len(normalized) > MaxDescriptionBytes {
		return newValidationError("description", fmt.Sprintf("description exceeds maximum size of %d bytes", MaxDescriptionBytes))
	}

	if bad, msg := containsDangerousDescriptionPayload(normalized); bad {
		return newValidationError("description", msg)
	}
	decoded := html.UnescapeString(normalized)
	if decoded != normalized {
		if bad, msg := containsDangerousDescriptionPayload(decoded); bad {
			return newValidationError("description", msg)
		}
	}

	*desc = normalized
	return nil
}

// ValidateName validates collection and item names against UTF-8 validity, emptiness, and the 150-rune limit.
func ValidateName(name string) error {
	if !utf8.ValidString(name) {
		return newValidationError("name", "name contains invalid UTF-8")
	}
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return newValidationError("name", "name is required")
	}
	if utf8.RuneCountInString(trimmed) > 150 {
		return newValidationError("name", "name exceeds maximum length of 150 characters")
	}
	return nil
}

func validateName(name string) error {
	return ValidateName(name)
}

func validateType(itemType domain.ItemType) error {
	switch itemType {
	case domain.ItemTypeFolder, domain.ItemTypeRequest:
		return nil
	default:
		return newValidationError("type", "must be 'folder' or 'request'")
	}
}

func validateMethod(method *string, itemType domain.ItemType) error {
	if itemType == domain.ItemTypeFolder {
		return nil
	}
	if method == nil || strings.TrimSpace(*method) == "" {
		return nil
	}
	m := strings.ToUpper(strings.TrimSpace(*method))
	switch m {
	case "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS":
		return nil
	default:
		return newValidationError("method", "unsupported HTTP method")
	}
}

func validateBodyType(bodyType *string) error {
	if bodyType == nil || strings.TrimSpace(*bodyType) == "" {
		return nil
	}
	bt := strings.TrimSpace(*bodyType)
	switch bt {
	case "none", "json", "xml", "raw", "x-www-form-urlencoded", "form-data", "binary", "graphql":
		return nil
	default:
		return newValidationError("body_type", "unsupported body type")
	}
}

func validateRawType(rawType *string) error {
	if rawType == nil || strings.TrimSpace(*rawType) == "" {
		return nil
	}
	rt := strings.TrimSpace(*rawType)
	switch rt {
	case "text", "json", "xml", "html":
		return nil
	default:
		return newValidationError("raw_type", "unsupported raw type")
	}
}

func validateKeyValueArray(raw *json.RawMessage, fieldName string) error {
	if raw == nil {
		return nil
	}
	trimmed := strings.TrimSpace(string(*raw))
	if trimmed == "" || trimmed == "null" {
		return nil
	}

	var rawItems []json.RawMessage
	if err := json.Unmarshal([]byte(trimmed), &rawItems); err != nil {
		return newValidationError(fieldName, "must be a JSON array")
	}

	for i, elem := range rawItems {
		elemTrimmed := strings.TrimSpace(string(elem))
		if elemTrimmed == "" || elemTrimmed == "null" {
			return newValidationError(fmt.Sprintf("%s[%d]", fieldName, i), "item cannot be null")
		}

		var itemMap map[string]any
		if err := json.Unmarshal([]byte(elemTrimmed), &itemMap); err != nil {
			return newValidationError(fmt.Sprintf("%s[%d]", fieldName, i), "item must be a key-value object")
		}

		if idVal, exists := itemMap["id"]; exists && idVal != nil {
			if _, ok := idVal.(string); !ok {
				return newValidationError(fmt.Sprintf("%s[%d].id", fieldName, i), "must be a string")
			}
		}

		if keyVal, exists := itemMap["key"]; exists && keyVal != nil {
			if _, ok := keyVal.(string); !ok {
				return newValidationError(fmt.Sprintf("%s[%d].key", fieldName, i), "must be a string")
			}
		}

		if valVal, exists := itemMap["value"]; exists && valVal != nil {
			if _, ok := valVal.(string); !ok {
				return newValidationError(fmt.Sprintf("%s[%d].value", fieldName, i), "must be a string")
			}
		}

		if enabledVal, exists := itemMap["enabled"]; exists && enabledVal != nil {
			if _, ok := enabledVal.(bool); !ok {
				return newValidationError(fmt.Sprintf("%s[%d].enabled", fieldName, i), "must be a boolean")
			}
		}

		if descVal, exists := itemMap["description"]; exists && descVal != nil {
			if _, ok := descVal.(string); !ok {
				return newValidationError(fmt.Sprintf("%s[%d].description", fieldName, i), "must be a string")
			}
		}
	}

	return nil
}

func validateAuthConfigWithMode(raw *json.RawMessage, allowInherit bool) error {
	if raw == nil {
		return nil
	}
	trimmed := strings.TrimSpace(string(*raw))
	if trimmed == "" || trimmed == "null" {
		return nil
	}

	var authMap map[string]any
	if err := json.Unmarshal([]byte(trimmed), &authMap); err != nil {
		return newValidationError("auth", "must be a JSON object")
	}

	typeVal, exists := authMap["type"]
	if !exists || typeVal == nil {
		return newValidationError("auth.type", "type is required")
	}
	typeStr, ok := typeVal.(string)
	if !ok {
		return newValidationError("auth.type", "type must be a string")
	}

	switch typeStr {
	case "none", "bearer", "basic", "apikey", "oauth2", "oauth1", "awsv4", "jwt", "digest", "hawk", "edgegrid", "asap", "ntlm":
		// valid
	case "inherit":
		if !allowInherit {
			return newValidationError("auth.type", "collection auth cannot use 'inherit'")
		}
	default:
		return newValidationError("auth.type", "unsupported auth type")
	}

	for _, stringField := range []string{"bearerToken", "basicUsername", "basicPassword", "apiKeyKey", "apiKeyValue"} {
		if val, exists := authMap[stringField]; exists && val != nil {
			if _, ok := val.(string); !ok {
				return newValidationError("auth."+stringField, "must be a string")
			}
		}
	}

	if inVal, exists := authMap["apiKeyIn"]; exists && inVal != nil {
		inStr, ok := inVal.(string)
		if !ok || (inStr != "header" && inStr != "query") {
			return newValidationError("auth.apiKeyIn", "must be 'header' or 'query'")
		}
	}

	if oauth2Val, exists := authMap["oauth2"]; exists && oauth2Val != nil {
		if err := validateOAuth2Config(oauth2Val); err != nil {
			return err
		}
	}

	if oauth1Val, exists := authMap["oauth1"]; exists && oauth1Val != nil {
		if err := validateOAuth1Config(oauth1Val); err != nil {
			return err
		}
	}

	if awsv4Val, exists := authMap["awsv4"]; exists && awsv4Val != nil {
		if err := validateAwsV4Config(awsv4Val); err != nil {
			return err
		}
	}

	if jwtVal, exists := authMap["jwt"]; exists && jwtVal != nil {
		if err := validateJwtConfig(jwtVal); err != nil {
			return err
		}
	}

	if digestVal, exists := authMap["digest"]; exists && digestVal != nil {
		if err := validateDigestConfig(digestVal); err != nil {
			return err
		}
	}

	if hawkVal, exists := authMap["hawk"]; exists && hawkVal != nil {
		if err := validateHawkConfig(hawkVal); err != nil {
			return err
		}
	}

	if edgeGridVal, exists := authMap["edgegrid"]; exists && edgeGridVal != nil {
		if err := validateEdgeGridConfig(edgeGridVal); err != nil {
			return err
		}
	}

	if asapVal, exists := authMap["asap"]; exists && asapVal != nil {
		if err := validateAsapConfig(asapVal); err != nil {
			return err
		}
	}

	if ntlmVal, exists := authMap["ntlm"]; exists && ntlmVal != nil {
		if err := validateNtlmConfig(ntlmVal); err != nil {
			return err
		}
	}

	return nil
}

func validateOAuth1Config(raw any) error {
	oauth1Map, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.oauth1", "must be a JSON object")
	}

	if sigVal, exists := oauth1Map["signatureMethod"]; exists && sigVal != nil {
		sigStr, ok := sigVal.(string)
		if !ok {
			return newValidationError("auth.oauth1.signatureMethod", "must be a string")
		}
		if strings.TrimSpace(sigStr) != "" {
			switch sigStr {
			case "HMAC-SHA1", "HMAC-SHA256", "HMAC-SHA512", "RSA-SHA1", "RSA-SHA256", "RSA-SHA512", "PLAINTEXT":
			default:
				return newValidationError("auth.oauth1.signatureMethod", "unsupported OAuth 1.0 signatureMethod")
			}
		}
	}

	for _, strField := range []string{
		"consumerKey",
		"consumerSecret",
		"token",
		"tokenSecret",
		"privateKey",
		"callback",
		"verifier",
		"timestamp",
		"nonce",
		"version",
		"realm",
	} {
		if val, exists := oauth1Map[strField]; exists && val != nil {
			if _, ok := val.(string); !ok {
				return newValidationError("auth.oauth1."+strField, "must be a string")
			}
		}
	}

	for _, boolField := range []string{
		"addParamsToHeader",
		"addEmptyParamsToSign",
		"includeBodyHash",
		"encodeSignature",
	} {
		if val, exists := oauth1Map[boolField]; exists && val != nil {
			if _, ok := val.(bool); !ok {
				return newValidationError("auth.oauth1."+boolField, "must be a boolean")
			}
		}
	}

	return nil
}

func validateDigestConfig(raw any) error {
	digestMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.digest", "must be a JSON object")
	}

	if algVal, exists := digestMap["algorithm"]; exists && algVal != nil {
		algStr, ok := algVal.(string)
		if !ok {
			return newValidationError("auth.digest.algorithm", "must be a string")
		}
		if strings.TrimSpace(algStr) != "" {
			switch algStr {
			case "MD5", "MD5-sess", "SHA-256", "SHA-256-sess", "SHA-512-256", "SHA-512-256-sess":
			default:
				return newValidationError("auth.digest.algorithm", "unsupported Digest algorithm")
			}
		}
	}

	if qopVal, exists := digestMap["qop"]; exists && qopVal != nil {
		qopStr, ok := qopVal.(string)
		if !ok {
			return newValidationError("auth.digest.qop", "must be a string")
		}
		if strings.TrimSpace(qopStr) != "" && qopStr != "auth" && qopStr != "auth-int" {
			return newValidationError("auth.digest.qop", "must be 'auth' or 'auth-int'")
		}
	}

	for _, strField := range []string{
		"username",
		"password",
		"realm",
		"nonce",
		"nonceCount",
		"clientNonce",
		"opaque",
	} {
		if val, exists := digestMap[strField]; exists && val != nil {
			if _, ok := val.(string); !ok {
				return newValidationError("auth.digest."+strField, "must be a string")
			}
		}
	}

	if retryVal, exists := digestMap["disableRetryRequest"]; exists && retryVal != nil {
		if _, ok := retryVal.(bool); !ok {
			return newValidationError("auth.digest.disableRetryRequest", "must be a boolean")
		}
	}

	return nil
}

func validateJwtConfig(raw any) error {
	jwtMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.jwt", "must be a JSON object")
	}

	if algVal, exists := jwtMap["algorithm"]; exists && algVal != nil {
		algStr, ok := algVal.(string)
		if !ok {
			return newValidationError("auth.jwt.algorithm", "must be a string")
		}
		if strings.TrimSpace(algStr) != "" {
			switch algStr {
			case "HS256", "HS384", "HS512", "RS256", "RS384", "RS512", "ES256", "ES384", "ES512", "PS256", "PS384", "PS512", "EdDSA":
			default:
				return newValidationError("auth.jwt.algorithm", "unsupported JWT algorithm")
			}
		}
	}

	if addToVal, exists := jwtMap["addTokenTo"]; exists && addToVal != nil {
		addToStr, ok := addToVal.(string)
		if !ok || (addToStr != "header" && addToStr != "query") {
			return newValidationError("auth.jwt.addTokenTo", "must be 'header' or 'query'")
		}
	}

	for _, strField := range []string{
		"secret",
		"privateKey",
		"privateKeyPassphrase",
		"payload",
		"headers",
		"headerName",
		"headerPrefix",
		"queryParamKey",
	} {
		if val, exists := jwtMap[strField]; exists && val != nil {
			if _, ok := val.(string); !ok {
				return newValidationError("auth.jwt."+strField, "must be a string")
			}
		}
	}

	for _, boolField := range []string{
		"isSecretBase64Encoded",
		"autoIat",
		"autoJti",
	} {
		if val, exists := jwtMap[boolField]; exists && val != nil {
			if _, ok := val.(bool); !ok {
				return newValidationError("auth.jwt."+boolField, "must be a boolean")
			}
		}
	}

	if expVal, exists := jwtMap["expiresInSeconds"]; exists && expVal != nil {
		expNum, ok := expVal.(float64)
		if !ok || math.IsNaN(expNum) || math.IsInf(expNum, 0) || expNum < 1 || expNum > 31536000 || math.Trunc(expNum) != expNum {
			return newValidationError("auth.jwt.expiresInSeconds", "must be an integer between 1 and 31536000")
		}
	}

	return nil
}

func validateAwsV4Config(raw any) error {
	awsMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.awsv4", "must be a JSON object")
	}

	for _, strField := range []string{
		"accessKey",
		"secretKey",
		"region",
		"service",
		"sessionToken",
	} {
		if val, exists := awsMap[strField]; exists && val != nil {
			if _, ok := val.(string); !ok {
				return newValidationError("auth.awsv4."+strField, "must be a string")
			}
		}
	}

	if queryVal, exists := awsMap["addAuthDataToQuery"]; exists && queryVal != nil {
		if _, ok := queryVal.(bool); !ok {
			return newValidationError("auth.awsv4.addAuthDataToQuery", "must be a boolean")
		}
	}

	if expiresVal, exists := awsMap["expires"]; exists && expiresVal != nil {
		expiresNum, ok := expiresVal.(float64)
		if !ok || math.IsNaN(expiresNum) || math.IsInf(expiresNum, 0) || expiresNum < 1 || expiresNum > 604800 || math.Trunc(expiresNum) != expiresNum {
			return newValidationError("auth.awsv4.expires", "must be an integer between 1 and 604800")
		}
	}

	return nil
}

func validateOAuth2Config(raw any) error {
	oauthMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.oauth2", "must be a JSON object")
	}

	if grantVal, exists := oauthMap["grantType"]; exists && grantVal != nil {
		grantStr, ok := grantVal.(string)
		if !ok {
			return newValidationError("auth.oauth2.grantType", "must be a string")
		}
		switch grantStr {
		case "authorization_code", "authorization_code_with_pkce", "implicit", "client_credentials", "password_credentials", "refresh_token", "device_code", "jwt_bearer":
		default:
			return newValidationError("auth.oauth2.grantType", "unsupported grantType")
		}
	}

	if modeVal, exists := oauthMap["jwtAssertionMode"]; exists && modeVal != nil {
		modeStr, ok := modeVal.(string)
		if !ok || (modeStr != "sign" && modeStr != "raw") {
			return newValidationError("auth.oauth2.jwtAssertionMode", "must be 'sign' or 'raw'")
		}
	}

	if algVal, exists := oauthMap["jwtAssertionAlgorithm"]; exists && algVal != nil {
		algStr, ok := algVal.(string)
		if !ok {
			return newValidationError("auth.oauth2.jwtAssertionAlgorithm", "must be a string")
		}
		if strings.TrimSpace(algStr) != "" {
			switch algStr {
			case "HS256", "HS384", "HS512", "RS256", "RS384", "RS512", "ES256", "ES384", "ES512", "PS256", "PS384", "PS512", "EdDSA":
			default:
				return newValidationError("auth.oauth2.jwtAssertionAlgorithm", "unsupported JWT assertion algorithm")
			}
		}
	}

	if secretB64Val, exists := oauthMap["jwtAssertionSecretBase64"]; exists && secretB64Val != nil {
		if _, ok := secretB64Val.(bool); !ok {
			return newValidationError("auth.oauth2.jwtAssertionSecretBase64", "must be a boolean")
		}
	}

	if expVal, exists := oauthMap["jwtAssertionExpiresInSeconds"]; exists && expVal != nil {
		expNum, ok := expVal.(float64)
		if !ok || math.IsNaN(expNum) || math.IsInf(expNum, 0) || expNum < 1 || expNum > 86400 || math.Trunc(expNum) != expNum {
			return newValidationError("auth.oauth2.jwtAssertionExpiresInSeconds", "must be an integer between 1 and 86400")
		}
	}

	if addToVal, exists := oauthMap["addTokenTo"]; exists && addToVal != nil {
		addToStr, ok := addToVal.(string)
		if !ok || (addToStr != "header" && addToStr != "query") {
			return newValidationError("auth.oauth2.addTokenTo", "must be 'header' or 'query'")
		}
	}

	if clientAuthVal, exists := oauthMap["clientAuthentication"]; exists && clientAuthVal != nil {
		clientAuthStr, ok := clientAuthVal.(string)
		if !ok || (clientAuthStr != "header" && clientAuthStr != "body") {
			return newValidationError("auth.oauth2.clientAuthentication", "must be 'header' or 'body'")
		}
	}

	if pkceVal, exists := oauthMap["pkceMethod"]; exists && pkceVal != nil {
		pkceStr, ok := pkceVal.(string)
		if !ok || (pkceStr != "S256" && pkceStr != "plain") {
			return newValidationError("auth.oauth2.pkceMethod", "must be 'S256' or 'plain'")
		}
	}

	if sourceVal, exists := oauthMap["tokenSource"]; exists && sourceVal != nil {
		sourceStr, ok := sourceVal.(string)
		if !ok || (sourceStr != "access_token" && sourceStr != "id_token") {
			return newValidationError("auth.oauth2.tokenSource", "must be 'access_token' or 'id_token'")
		}
	}

	if autoRefreshVal, exists := oauthMap["autoRefresh"]; exists && autoRefreshVal != nil {
		if _, ok := autoRefreshVal.(bool); !ok {
			return newValidationError("auth.oauth2.autoRefresh", "must be a boolean")
		}
	}

	for _, strField := range []string{
		"selectedTokenId",
		"tokenName",
		"accessToken",
		"headerPrefix",
		"queryParamKey",
		"authUrl",
		"accessTokenUrl",
		"deviceAuthUrl",
		"callbackUrl",
		"clientId",
		"clientSecret",
		"scope",
		"state",
		"username",
		"password",
		"refreshToken",
		"codeVerifier",
		"jwtAssertion",
		"jwtAssertionSecret",
		"jwtAssertionPrivateKey",
		"jwtAssertionPrivateKeyPassphrase",
		"jwtAssertionPayload",
		"jwtAssertionHeaders",
	} {
		if val, exists := oauthMap[strField]; exists && val != nil {
			if _, ok := val.(string); !ok {
				return newValidationError("auth.oauth2."+strField, "must be a string")
			}
		}
	}

	if extraVal, exists := oauthMap["extraParams"]; exists && extraVal != nil {
		extraSlice, ok := extraVal.([]any)
		if !ok {
			return newValidationError("auth.oauth2.extraParams", "must be an array")
		}
		for i, elem := range extraSlice {
			paramMap, ok := elem.(map[string]any)
			if !ok {
				return newValidationError(fmt.Sprintf("auth.oauth2.extraParams[%d]", i), "must be an object")
			}
			for _, sf := range []string{"id", "key", "value"} {
				if v, ok := paramMap[sf]; ok && v != nil {
					if _, isStr := v.(string); !isStr {
						return newValidationError(fmt.Sprintf("auth.oauth2.extraParams[%d].%s", i, sf), "must be a string")
					}
				}
			}
			if en, ok := paramMap["enabled"]; ok && en != nil {
				if _, isBool := en.(bool); !isBool {
					return newValidationError(fmt.Sprintf("auth.oauth2.extraParams[%d].enabled", i), "must be a boolean")
				}
			}
			if target, ok := paramMap["sendIn"]; ok && target != nil {
				tStr, isStr := target.(string)
				if !isStr || (tStr != "auth" && tStr != "token" && tStr != "refresh") {
					return newValidationError(fmt.Sprintf("auth.oauth2.extraParams[%d].sendIn", i), "must be 'auth', 'token', or 'refresh'")
				}
			}
		}
	}

	return nil
}

// ValidateCollectionAuthConfig validates collection-level auth (disallowing 'inherit').
func ValidateCollectionAuthConfig(raw *json.RawMessage) error {
	return validateAuthConfigWithMode(raw, false)
}

func validateHawkConfig(raw any) error {
	hawkMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.hawk", "must be a JSON object")
	}
	if algVal, exists := hawkMap["algorithm"]; exists && algVal != nil {
		algStr, ok := algVal.(string)
		if !ok {
			return newValidationError("auth.hawk.algorithm", "must be a string")
		}
		if strings.TrimSpace(algStr) != "" && algStr != "sha256" && algStr != "sha1" {
			return newValidationError("auth.hawk.algorithm", "must be 'sha256' or 'sha1'")
		}
	}
	if incVal, exists := hawkMap["includePayloadHash"]; exists && incVal != nil {
		if _, ok := incVal.(bool); !ok {
			return newValidationError("auth.hawk.includePayloadHash", "must be a boolean")
		}
	}
	for _, strField := range []string{"authId", "authKey", "user", "nonce", "timestamp", "ext", "app", "dlg"} {
		if val, exists := hawkMap[strField]; exists && val != nil {
			if _, ok := val.(string); !ok {
				return newValidationError("auth.hawk."+strField, "must be a string")
			}
		}
	}
	return nil
}

func validateEdgeGridConfig(raw any) error {
	egMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.edgegrid", "must be a JSON object")
	}
	for _, strField := range []string{"accessToken", "clientToken", "clientSecret", "nonce", "timestamp", "baseURL", "headersToSign"} {
		if val, exists := egMap[strField]; exists && val != nil {
			if _, ok := val.(string); !ok {
				return newValidationError("auth.edgegrid."+strField, "must be a string")
			}
		}
	}
	if maxVal, exists := egMap["maxBody"]; exists && maxVal != nil {
		maxNum, ok := maxVal.(float64)
		if !ok || math.IsNaN(maxNum) || math.IsInf(maxNum, 0) || maxNum < 1 || maxNum > 10485760 || math.Trunc(maxNum) != maxNum {
			return newValidationError("auth.edgegrid.maxBody", "must be an integer between 1 and 10485760")
		}
	}
	return nil
}

func validateAsapConfig(raw any) error {
	asapMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.asap", "must be a JSON object")
	}
	if algVal, exists := asapMap["algorithm"]; exists && algVal != nil {
		algStr, ok := algVal.(string)
		if !ok {
			return newValidationError("auth.asap.algorithm", "must be a string")
		}
		if strings.TrimSpace(algStr) != "" {
			switch algStr {
			case "RS256", "RS384", "RS512", "ES256", "ES384", "ES512", "PS256", "PS384", "PS512", "EdDSA":
			default:
				return newValidationError("auth.asap.algorithm", "unsupported ASAP algorithm")
			}
		}
	}
	for _, strField := range []string{"issuer", "audience", "subject", "kid", "privateKey", "privateKeyPassphrase", "claims"} {
		if val, exists := asapMap[strField]; exists && val != nil {
			if _, ok := val.(string); !ok {
				return newValidationError("auth.asap."+strField, "must be a string")
			}
		}
	}
	if expVal, exists := asapMap["expiresInSeconds"]; exists && expVal != nil {
		expNum, ok := expVal.(float64)
		if !ok || math.IsNaN(expNum) || math.IsInf(expNum, 0) || expNum < 1 || expNum > 3600 || math.Trunc(expNum) != expNum {
			return newValidationError("auth.asap.expiresInSeconds", "must be an integer between 1 and 3600")
		}
	}
	return nil
}

func validateNtlmConfig(raw any) error {
	ntlmMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.ntlm", "must be a JSON object")
	}
	for _, strField := range []string{"username", "password", "domain", "workstation"} {
		if val, exists := ntlmMap[strField]; exists && val != nil {
			if _, ok := val.(string); !ok {
				return newValidationError("auth.ntlm."+strField, "must be a string")
			}
		}
	}
	return nil
}

func validateAuthConfig(raw *json.RawMessage) error {
	return validateAuthConfigWithMode(raw, true)
}

func validateFormDataArray(raw *json.RawMessage) error {
	if raw == nil {
		return nil
	}
	trimmed := strings.TrimSpace(string(*raw))
	if trimmed == "" || trimmed == "null" {
		return nil
	}

	var rawItems []json.RawMessage
	if err := json.Unmarshal([]byte(trimmed), &rawItems); err != nil {
		return newValidationError("body_form_data", "must be a JSON array")
	}

	for i, elem := range rawItems {
		elemTrimmed := strings.TrimSpace(string(elem))
		if elemTrimmed == "" || elemTrimmed == "null" {
			return newValidationError(fmt.Sprintf("body_form_data[%d]", i), "item cannot be null")
		}

		var itemMap map[string]any
		if err := json.Unmarshal([]byte(elemTrimmed), &itemMap); err != nil {
			return newValidationError(fmt.Sprintf("body_form_data[%d]", i), "item must be an object")
		}

		if idVal, exists := itemMap["id"]; exists && idVal != nil {
			if _, ok := idVal.(string); !ok {
				return newValidationError(fmt.Sprintf("body_form_data[%d].id", i), "must be a string")
			}
		}

		if keyVal, exists := itemMap["key"]; exists && keyVal != nil {
			if _, ok := keyVal.(string); !ok {
				return newValidationError(fmt.Sprintf("body_form_data[%d].key", i), "must be a string")
			}
		}

		if valVal, exists := itemMap["value"]; exists && valVal != nil {
			if _, ok := valVal.(string); !ok {
				return newValidationError(fmt.Sprintf("body_form_data[%d].value", i), "must be a string")
			}
		}

		if typeVal, exists := itemMap["type"]; exists && typeVal != nil {
			if tStr, ok := typeVal.(string); !ok || (tStr != "text" && tStr != "file") {
				return newValidationError(fmt.Sprintf("body_form_data[%d].type", i), "type must be 'text' or 'file'")
			}
		}

		if enabledVal, exists := itemMap["enabled"]; exists && enabledVal != nil {
			if _, ok := enabledVal.(bool); !ok {
				return newValidationError(fmt.Sprintf("body_form_data[%d].enabled", i), "must be a boolean")
			}
		}

		if descVal, exists := itemMap["description"]; exists && descVal != nil {
			if _, ok := descVal.(string); !ok {
				return newValidationError(fmt.Sprintf("body_form_data[%d].description", i), "must be a string")
			}
		}

		if fileNameVal, exists := itemMap["fileName"]; exists && fileNameVal != nil {
			if _, ok := fileNameVal.(string); !ok {
				return newValidationError(fmt.Sprintf("body_form_data[%d].fileName", i), "must be a string")
			}
		}

		if fileSizeVal, exists := itemMap["fileSize"]; exists && fileSizeVal != nil {
			sizeFloat, ok := fileSizeVal.(float64)
			if !ok || math.IsNaN(sizeFloat) || math.IsInf(sizeFloat, 0) || sizeFloat < 0 || math.Trunc(sizeFloat) != sizeFloat {
				return newValidationError(fmt.Sprintf("body_form_data[%d].fileSize", i), "must be a non-negative integer")
			}
		}

		if fileTypeVal, exists := itemMap["fileType"]; exists && fileTypeVal != nil {
			if _, ok := fileTypeVal.(string); !ok {
				return newValidationError(fmt.Sprintf("body_form_data[%d].fileType", i), "must be a string")
			}
		}

		if reselectVal, exists := itemMap["needsReselection"]; exists && reselectVal != nil {
			if _, ok := reselectVal.(bool); !ok {
				return newValidationError(fmt.Sprintf("body_form_data[%d].needsReselection", i), "must be a boolean")
			}
		}

		if ctVal, exists := itemMap["contentType"]; exists && ctVal != nil {
			ctStr, ok := ctVal.(string)
			if !ok {
				return newValidationError(fmt.Sprintf("body_form_data[%d].contentType", i), "must be a string")
			}
			if len(ctStr) > 255 {
				return newValidationError(fmt.Sprintf("body_form_data[%d].contentType", i), "must not exceed 255 characters")
			}
			for _, r := range ctStr {
				if r < 0x20 || r == 0x7f {
					return newValidationError(fmt.Sprintf("body_form_data[%d].contentType", i), "must not contain control characters")
				}
			}
		}
	}

	return nil
}

func validateRequestSettings(raw *json.RawMessage) error {
	if raw == nil {
		return nil
	}
	trimmed := strings.TrimSpace(string(*raw))
	if trimmed == "" || trimmed == "null" {
		return nil
	}

	var obj map[string]any
	if err := json.Unmarshal([]byte(trimmed), &obj); err != nil {
		return newValidationError("settings", "must be a JSON object")
	}
	if obj == nil {
		return nil
	}

	for key, val := range obj {
		switch key {
		case "followRedirects":
			if val != nil {
				if _, ok := val.(bool); !ok {
					return newValidationError("settings.followRedirects", "must be a boolean")
				}
			}
		case "timeoutMs":
			if val != nil {
				num, ok := val.(float64)
				if !ok || math.IsNaN(num) || math.IsInf(num, 0) || math.Trunc(num) != num || num < 0 || num > 600000 {
					return newValidationError("settings.timeoutMs", "must be an integer between 0 and 600000")
				}
			}
		default:
			return newValidationError(fmt.Sprintf("settings.%s", key), "unsupported setting key")
		}
	}

	return nil
}

func ValidateCollectionItem(item *domain.CollectionItem) error {
	if item == nil {
		return newValidationError("item", "item cannot be nil")
	}
	if err := validateName(item.Name); err != nil {
		return err
	}
	if err := ValidateDescription(item.Description); err != nil {
		return err
	}
	if err := validateType(item.Type); err != nil {
		return err
	}
	if err := validateMethod(item.Method, item.Type); err != nil {
		return err
	}
	if err := validateBodyType(item.BodyType); err != nil {
		return err
	}
	if err := validateRawType(item.RawType); err != nil {
		return err
	}
	if err := validateKeyValueArray(item.Params, "params"); err != nil {
		return err
	}
	if err := validateKeyValueArray(item.PathVariables, "path_variables"); err != nil {
		return err
	}
	if err := validateKeyValueArray(item.Headers, "headers"); err != nil {
		return err
	}
	if err := validateAuthConfig(item.Auth); err != nil {
		return err
	}
	if err := validateFormDataArray(item.BodyFormData); err != nil {
		return err
	}
	if err := validateRequestSettings(item.Settings); err != nil {
		return err
	}
	if item.Examples.Present {
		normalized, err := ValidateAndNormalizeExamples(item.Examples, item.Type)
		if err != nil {
			return err
		}
		item.Examples = domain.NewOptionalRawJSON(normalized)
	}
	return nil
}

func ValidateImportItem(item *ImportItemRequest) error {
	if item == nil {
		return newValidationError("item", "item cannot be nil")
	}
	if err := validateName(item.Name); err != nil {
		return err
	}
	if err := ValidateDescription(item.Description); err != nil {
		return err
	}
	itemType := domain.ItemType(item.Type)
	if item.Type == "" {
		itemType = domain.ItemTypeRequest
	}
	if err := validateType(itemType); err != nil {
		return err
	}
	if itemType != domain.ItemTypeFolder && len(item.Items) > 0 {
		return newValidationError("items", "only folder items may contain child items")
	}
	if err := validateMethod(item.Method, itemType); err != nil {
		return err
	}
	if err := validateBodyType(item.BodyType); err != nil {
		return err
	}
	if err := validateRawType(item.RawType); err != nil {
		return err
	}
	if err := validateKeyValueArray(item.Params, "params"); err != nil {
		return err
	}
	if err := validateKeyValueArray(item.PathVariables, "path_variables"); err != nil {
		return err
	}
	if err := validateKeyValueArray(item.Headers, "headers"); err != nil {
		return err
	}
	if err := validateAuthConfig(item.Auth); err != nil {
		return err
	}
	if err := validateFormDataArray(item.BodyFormData); err != nil {
		return err
	}
	if err := validateRequestSettings(item.Settings); err != nil {
		return err
	}
	if item.Examples.Present {
		normalized, err := ValidateAndNormalizeExamples(item.Examples, itemType)
		if err != nil {
			return err
		}
		item.Examples = domain.NewOptionalRawJSON(normalized)
	}
	return nil
}
