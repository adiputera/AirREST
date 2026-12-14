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

func validateMapStringFields(m map[string]any, prefix string, fields ...string) error {
	for _, field := range fields {
		if val, exists := m[field]; exists && val != nil {
			if _, ok := val.(string); !ok {
				return newValidationError(prefix+"."+field, "must be a string")
			}
		}
	}
	return nil
}

func validateMapBoolFields(m map[string]any, prefix string, fields ...string) error {
	for _, field := range fields {
		if val, exists := m[field]; exists && val != nil {
			if _, ok := val.(bool); !ok {
				return newValidationError(prefix+"."+field, "must be a boolean")
			}
		}
	}
	return nil
}

func validateMapIntRangeField(m map[string]any, field, path string, minVal, maxVal float64, msg string) error {
	val, exists := m[field]
	if !exists || val == nil {
		return nil
	}
	num, ok := val.(float64)
	if !ok || math.IsNaN(num) || math.IsInf(num, 0) || num < minVal || num > maxVal || math.Trunc(num) != num {
		return newValidationError(path, msg)
	}
	return nil
}

func validateMapEnumField(m map[string]any, field, path string, allowBlank bool, msg string, allowed ...string) error {
	val, exists := m[field]
	if !exists || val == nil {
		return nil
	}
	str, ok := val.(string)
	if !ok {
		return newValidationError(path, "must be a string")
	}
	if allowBlank && strings.TrimSpace(str) == "" {
		return nil
	}
	for _, a := range allowed {
		if str == a {
			return nil
		}
	}
	return newValidationError(path, msg)
}

func parseJSONObjectArray(raw *json.RawMessage, fieldName, nonObjectMsg string) ([]map[string]any, error) {
	if raw == nil {
		return nil, nil
	}
	trimmed := strings.TrimSpace(string(*raw))
	if trimmed == "" || trimmed == "null" {
		return nil, nil
	}

	var rawItems []json.RawMessage
	if err := json.Unmarshal([]byte(trimmed), &rawItems); err != nil {
		return nil, newValidationError(fieldName, "must be a JSON array")
	}

	maps := make([]map[string]any, len(rawItems))
	for i, elem := range rawItems {
		elemTrimmed := strings.TrimSpace(string(elem))
		if elemTrimmed == "" || elemTrimmed == "null" {
			return nil, newValidationError(fmt.Sprintf("%s[%d]", fieldName, i), "item cannot be null")
		}
		var itemMap map[string]any
		if err := json.Unmarshal([]byte(elemTrimmed), &itemMap); err != nil {
			return nil, newValidationError(fmt.Sprintf("%s[%d]", fieldName, i), nonObjectMsg)
		}
		maps[i] = itemMap
	}
	return maps, nil
}

func validateKeyValueArray(raw *json.RawMessage, fieldName string) error {
	items, err := parseJSONObjectArray(raw, fieldName, "item must be a key-value object")
	if err != nil {
		return err
	}
	for i, itemMap := range items {
		prefix := fmt.Sprintf("%s[%d]", fieldName, i)
		if err := validateMapStringFields(itemMap, prefix, "id", "key", "value"); err != nil {
			return err
		}
		if err := validateMapBoolFields(itemMap, prefix, "enabled"); err != nil {
			return err
		}
		if err := validateMapStringFields(itemMap, prefix, "description"); err != nil {
			return err
		}
	}
	return nil
}

var nestedAuthValidators = []struct {
	key string
	fn  func(any) error
}{
	{"oauth2", validateOAuth2Config},
	{"oauth1", validateOAuth1Config},
	{"awsv4", validateAwsV4Config},
	{"jwt", validateJwtConfig},
	{"digest", validateDigestConfig},
	{"hawk", validateHawkConfig},
	{"edgegrid", validateEdgeGridConfig},
	{"asap", validateAsapConfig},
	{"ntlm", validateNtlmConfig},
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

	if err := validateMapStringFields(authMap, "auth", "bearerToken", "basicUsername", "basicPassword", "apiKeyKey", "apiKeyValue"); err != nil {
		return err
	}
	if inVal, exists := authMap["apiKeyIn"]; exists && inVal != nil {
		if inStr, ok := inVal.(string); !ok || (inStr != "header" && inStr != "query") {
			return newValidationError("auth.apiKeyIn", "must be 'header' or 'query'")
		}
	}

	for _, entry := range nestedAuthValidators {
		if subVal, exists := authMap[entry.key]; exists && subVal != nil {
			if err := entry.fn(subVal); err != nil {
				return err
			}
		}
	}
	return nil
}

func validateOAuth1Config(raw any) error {
	oauth1Map, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.oauth1", "must be a JSON object")
	}
	if err := validateMapEnumField(
		oauth1Map, "signatureMethod", "auth.oauth1.signatureMethod", true,
		"unsupported OAuth 1.0 signatureMethod",
		"HMAC-SHA1", "HMAC-SHA256", "HMAC-SHA512", "RSA-SHA1", "RSA-SHA256", "RSA-SHA512", "PLAINTEXT",
	); err != nil {
		return err
	}
	if err := validateMapStringFields(
		oauth1Map, "auth.oauth1",
		"consumerKey", "consumerSecret", "token", "tokenSecret", "privateKey",
		"callback", "verifier", "timestamp", "nonce", "version", "realm",
	); err != nil {
		return err
	}
	return validateMapBoolFields(
		oauth1Map, "auth.oauth1",
		"addParamsToHeader", "addEmptyParamsToSign", "includeBodyHash", "encodeSignature",
	)
}

func validateDigestConfig(raw any) error {
	digestMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.digest", "must be a JSON object")
	}
	if err := validateMapEnumField(
		digestMap, "algorithm", "auth.digest.algorithm", true,
		"unsupported Digest algorithm",
		"MD5", "MD5-sess", "SHA-256", "SHA-256-sess", "SHA-512-256", "SHA-512-256-sess",
	); err != nil {
		return err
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
	if err := validateMapStringFields(
		digestMap, "auth.digest",
		"username", "password", "realm", "nonce", "nonceCount", "clientNonce", "opaque",
	); err != nil {
		return err
	}
	return validateMapBoolFields(digestMap, "auth.digest", "disableRetryRequest")
}

func validateJwtConfig(raw any) error {
	jwtMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.jwt", "must be a JSON object")
	}
	if err := validateMapEnumField(
		jwtMap, "algorithm", "auth.jwt.algorithm", true,
		"unsupported JWT algorithm",
		"HS256", "HS384", "HS512", "RS256", "RS384", "RS512", "ES256", "ES384", "ES512", "PS256", "PS384", "PS512", "EdDSA",
	); err != nil {
		return err
	}
	if addToVal, exists := jwtMap["addTokenTo"]; exists && addToVal != nil {
		if addToStr, ok := addToVal.(string); !ok || (addToStr != "header" && addToStr != "query") {
			return newValidationError("auth.jwt.addTokenTo", "must be 'header' or 'query'")
		}
	}
	if err := validateMapStringFields(
		jwtMap, "auth.jwt",
		"secret", "privateKey", "privateKeyPassphrase", "payload",
		"headers", "headerName", "headerPrefix", "queryParamKey",
	); err != nil {
		return err
	}
	if err := validateMapBoolFields(jwtMap, "auth.jwt", "isSecretBase64Encoded", "autoIat", "autoJti"); err != nil {
		return err
	}
	return validateMapIntRangeField(jwtMap, "expiresInSeconds", "auth.jwt.expiresInSeconds", 1, 31536000, "must be an integer between 1 and 31536000")
}

func validateAwsV4Config(raw any) error {
	awsMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.awsv4", "must be a JSON object")
	}
	if err := validateMapStringFields(awsMap, "auth.awsv4", "accessKey", "secretKey", "region", "service", "sessionToken"); err != nil {
		return err
	}
	if err := validateMapBoolFields(awsMap, "auth.awsv4", "addAuthDataToQuery"); err != nil {
		return err
	}
	return validateMapIntRangeField(awsMap, "expires", "auth.awsv4.expires", 1, 604800, "must be an integer between 1 and 604800")
}

func validateOAuth2Config(raw any) error {
	oauthMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.oauth2", "must be a JSON object")
	}
	if err := validateMapEnumField(
		oauthMap, "grantType", "auth.oauth2.grantType", false,
		"unsupported grantType",
		"authorization_code", "authorization_code_with_pkce", "implicit", "client_credentials",
		"password_credentials", "refresh_token", "device_code", "jwt_bearer",
	); err != nil {
		return err
	}
	if modeVal, exists := oauthMap["jwtAssertionMode"]; exists && modeVal != nil {
		if modeStr, ok := modeVal.(string); !ok || (modeStr != "sign" && modeStr != "raw") {
			return newValidationError("auth.oauth2.jwtAssertionMode", "must be 'sign' or 'raw'")
		}
	}
	if err := validateMapEnumField(
		oauthMap, "jwtAssertionAlgorithm", "auth.oauth2.jwtAssertionAlgorithm", true,
		"unsupported JWT assertion algorithm",
		"HS256", "HS384", "HS512", "RS256", "RS384", "RS512", "ES256", "ES384", "ES512", "PS256", "PS384", "PS512", "EdDSA",
	); err != nil {
		return err
	}
	if err := validateMapBoolFields(oauthMap, "auth.oauth2", "jwtAssertionSecretBase64"); err != nil {
		return err
	}
	if err := validateMapIntRangeField(oauthMap, "jwtAssertionExpiresInSeconds", "auth.oauth2.jwtAssertionExpiresInSeconds", 1, 86400, "must be an integer between 1 and 86400"); err != nil {
		return err
	}

	for _, check := range []struct {
		field, msg string
		allowed    []string
	}{
		{"addTokenTo", "must be 'header' or 'query'", []string{"header", "query"}},
		{"clientAuthentication", "must be 'header' or 'body'", []string{"header", "body"}},
		{"pkceMethod", "must be 'S256' or 'plain'", []string{"S256", "plain"}},
		{"tokenSource", "must be 'access_token' or 'id_token'", []string{"access_token", "id_token"}},
	} {
		if val, exists := oauthMap[check.field]; exists && val != nil {
			s, ok := val.(string)
			matched := false
			for _, a := range check.allowed {
				if ok && s == a {
					matched = true
					break
				}
			}
			if !matched {
				return newValidationError("auth.oauth2."+check.field, check.msg)
			}
		}
	}

	if err := validateMapBoolFields(oauthMap, "auth.oauth2", "autoRefresh"); err != nil {
		return err
	}
	if err := validateMapStringFields(
		oauthMap, "auth.oauth2",
		"selectedTokenId", "tokenName", "accessToken", "headerPrefix", "queryParamKey",
		"authUrl", "accessTokenUrl", "deviceAuthUrl", "callbackUrl", "clientId", "clientSecret",
		"scope", "state", "username", "password", "refreshToken", "codeVerifier",
		"jwtAssertion", "jwtAssertionSecret", "jwtAssertionPrivateKey",
		"jwtAssertionPrivateKeyPassphrase", "jwtAssertionPayload", "jwtAssertionHeaders",
	); err != nil {
		return err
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
			prefix := fmt.Sprintf("auth.oauth2.extraParams[%d]", i)
			if err := validateMapStringFields(paramMap, prefix, "id", "key", "value"); err != nil {
				return err
			}
			if err := validateMapBoolFields(paramMap, prefix, "enabled"); err != nil {
				return err
			}
			if target, ok := paramMap["sendIn"]; ok && target != nil {
				tStr, isStr := target.(string)
				if !isStr || (tStr != "auth" && tStr != "token" && tStr != "refresh") {
					return newValidationError(prefix+".sendIn", "must be 'auth', 'token', or 'refresh'")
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
	if err := validateMapBoolFields(hawkMap, "auth.hawk", "includePayloadHash"); err != nil {
		return err
	}
	return validateMapStringFields(hawkMap, "auth.hawk", "authId", "authKey", "user", "nonce", "timestamp", "ext", "app", "dlg")
}

func validateEdgeGridConfig(raw any) error {
	egMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.edgegrid", "must be a JSON object")
	}
	if err := validateMapStringFields(egMap, "auth.edgegrid", "accessToken", "clientToken", "clientSecret", "nonce", "timestamp", "baseURL", "headersToSign"); err != nil {
		return err
	}
	return validateMapIntRangeField(egMap, "maxBody", "auth.edgegrid.maxBody", 1, 10485760, "must be an integer between 1 and 10485760")
}

func validateAsapConfig(raw any) error {
	asapMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.asap", "must be a JSON object")
	}
	if err := validateMapEnumField(
		asapMap, "algorithm", "auth.asap.algorithm", true,
		"unsupported ASAP algorithm",
		"RS256", "RS384", "RS512", "ES256", "ES384", "ES512", "PS256", "PS384", "PS512", "EdDSA",
	); err != nil {
		return err
	}
	if err := validateMapStringFields(asapMap, "auth.asap", "issuer", "audience", "subject", "kid", "privateKey", "privateKeyPassphrase", "claims"); err != nil {
		return err
	}
	return validateMapIntRangeField(asapMap, "expiresInSeconds", "auth.asap.expiresInSeconds", 1, 3600, "must be an integer between 1 and 3600")
}

func validateNtlmConfig(raw any) error {
	ntlmMap, ok := raw.(map[string]any)
	if !ok {
		return newValidationError("auth.ntlm", "must be a JSON object")
	}
	return validateMapStringFields(ntlmMap, "auth.ntlm", "username", "password", "domain", "workstation")
}

func validateFormDataArray(raw *json.RawMessage) error {
	items, err := parseJSONObjectArray(raw, "body_form_data", "item must be an object")
	if err != nil {
		return err
	}
	for i, itemMap := range items {
		prefix := fmt.Sprintf("body_form_data[%d]", i)
		if err := validateMapStringFields(itemMap, prefix, "id", "key", "value"); err != nil {
			return err
		}
		if typeVal, exists := itemMap["type"]; exists && typeVal != nil {
			if tStr, ok := typeVal.(string); !ok || (tStr != "text" && tStr != "file") {
				return newValidationError(prefix+".type", "type must be 'text' or 'file'")
			}
		}
		if err := validateMapBoolFields(itemMap, prefix, "enabled"); err != nil {
			return err
		}
		if err := validateMapStringFields(itemMap, prefix, "description", "fileName"); err != nil {
			return err
		}
		if err := validateMapIntRangeField(itemMap, "fileSize", prefix+".fileSize", 0, math.MaxFloat64, "must be a non-negative integer"); err != nil {
			return err
		}
		if err := validateMapStringFields(itemMap, prefix, "fileType"); err != nil {
			return err
		}
		if err := validateMapBoolFields(itemMap, prefix, "needsReselection"); err != nil {
			return err
		}
		if ctVal, exists := itemMap["contentType"]; exists && ctVal != nil {
			ctStr, ok := ctVal.(string)
			if !ok {
				return newValidationError(prefix+".contentType", "must be a string")
			}
			if len(ctStr) > 255 {
				return newValidationError(prefix+".contentType", "must not exceed 255 characters")
			}
			for _, r := range ctStr {
				if r < 0x20 || r == 0x7f {
					return newValidationError(prefix+".contentType", "must not contain control characters")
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

type validatableItemFields struct {
	name         string
	description  *string
	itemType     domain.ItemType
	hasChildren  bool
	method       *string
	bodyType     *string
	rawType      *string
	params       *json.RawMessage
	pathVars     *json.RawMessage
	headers      *json.RawMessage
	auth         *json.RawMessage
	bodyFormData *json.RawMessage
	settings     *json.RawMessage
	examples     *domain.OptionalRawJSON
}

func validateItemCore(f validatableItemFields) error {
	if err := ValidateName(f.name); err != nil {
		return err
	}
	if err := ValidateDescription(f.description); err != nil {
		return err
	}
	if err := validateType(f.itemType); err != nil {
		return err
	}
	if f.itemType != domain.ItemTypeFolder && f.hasChildren {
		return newValidationError("items", "only folder items may contain child items")
	}
	if err := validateMethod(f.method, f.itemType); err != nil {
		return err
	}
	if err := validateBodyType(f.bodyType); err != nil {
		return err
	}
	if err := validateRawType(f.rawType); err != nil {
		return err
	}
	if err := validateKeyValueArray(f.params, "params"); err != nil {
		return err
	}
	if err := validateKeyValueArray(f.pathVars, "path_variables"); err != nil {
		return err
	}
	if err := validateKeyValueArray(f.headers, "headers"); err != nil {
		return err
	}
	if err := validateAuthConfigWithMode(f.auth, true); err != nil {
		return err
	}
	if err := validateFormDataArray(f.bodyFormData); err != nil {
		return err
	}
	if err := validateRequestSettings(f.settings); err != nil {
		return err
	}
	if f.examples.Present {
		normalized, err := ValidateAndNormalizeExamples(*f.examples, f.itemType)
		if err != nil {
			return err
		}
		*f.examples = domain.NewOptionalRawJSON(normalized)
	}
	return nil
}

func ValidateCollectionItem(item *domain.CollectionItem) error {
	if item == nil {
		return newValidationError("item", "item cannot be nil")
	}
	return validateItemCore(validatableItemFields{
		name:         item.Name,
		description:  item.Description,
		itemType:     item.Type,
		method:       item.Method,
		bodyType:     item.BodyType,
		rawType:      item.RawType,
		params:       item.Params,
		pathVars:     item.PathVariables,
		headers:      item.Headers,
		auth:         item.Auth,
		bodyFormData: item.BodyFormData,
		settings:     item.Settings,
		examples:     &item.Examples,
	})
}

func ValidateImportItem(item *ImportItemRequest) error {
	if item == nil {
		return newValidationError("item", "item cannot be nil")
	}
	itemType := domain.ItemType(item.Type)
	if item.Type == "" {
		itemType = domain.ItemTypeRequest
	}
	return validateItemCore(validatableItemFields{
		name:         item.Name,
		description:  item.Description,
		itemType:     itemType,
		hasChildren:  len(item.Items) > 0,
		method:       item.Method,
		bodyType:     item.BodyType,
		rawType:      item.RawType,
		params:       item.Params,
		pathVars:     item.PathVariables,
		headers:      item.Headers,
		auth:         item.Auth,
		bodyFormData: item.BodyFormData,
		settings:     item.Settings,
		examples:     &item.Examples,
	})
}
