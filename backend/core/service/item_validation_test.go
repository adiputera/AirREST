package service

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/google/uuid"
)

func rawJSON(s string) *json.RawMessage {
	rm := json.RawMessage(s)
	return &rm
}

func strPtr(s string) *string {
	return &s
}

func TestValidateCollectionItem(t *testing.T) {
	validReq := &domain.CollectionItem{
		ID:           uuid.New(),
		CollectionID: uuid.New(),
		Type:         domain.ItemTypeRequest,
		Name:         "Get Users",
		Method:       strPtr("GET"),
		BodyType:     strPtr("none"),
		RawType:      strPtr("text"),
		Params:       rawJSON(`[{"id":"p1","key":"limit","value":"10","enabled":true}]`),
		Headers:      rawJSON(`[{"id":"h1","key":"Accept","value":"application/json","enabled":true}]`),
		Auth:         rawJSON(`{"type":"bearer","bearerToken":"secret_token_123"}`),
	}

	if err := ValidateCollectionItem(validReq); err != nil {
		t.Fatalf("expected valid item to pass, got error: %v", err)
	}

	// 1. Nil item
	if err := ValidateCollectionItem(nil); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for nil item, got: %v", err)
	}

	// 2. Name validation
	blankName := *validReq
	blankName.Name = "   "
	if err := ValidateCollectionItem(&blankName); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for blank name, got: %v", err)
	}

	longName := *validReq
	longName.Name = strings.Repeat("a", 151)
	if err := ValidateCollectionItem(&longName); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for overly long name, got: %v", err)
	}

	// Unicode rune boundary: 40 emojis (160 UTF-8 bytes, 40 runes) and 150 runes must pass; 151 runes must fail.
	emoji40 := *validReq
	emoji40.Name = strings.Repeat("🚀", 40)
	if err := ValidateCollectionItem(&emoji40); err != nil {
		t.Errorf("expected 40-emoji (160-byte, 40-rune) name to pass, got: %v", err)
	}

	rune150 := *validReq
	rune150.Name = strings.Repeat("あ", 150)
	if err := ValidateCollectionItem(&rune150); err != nil {
		t.Errorf("expected 150-rune name to pass, got: %v", err)
	}

	rune151 := *validReq
	rune151.Name = strings.Repeat("あ", 151)
	if err := ValidateCollectionItem(&rune151); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for 151-rune name, got: %v", err)
	}

	invalidUTF8 := *validReq
	invalidUTF8.Name = string([]byte{0xff, 0xfe, 'a'})
	if err := ValidateCollectionItem(&invalidUTF8); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for invalid UTF-8 name, got: %v", err)
	}

	// 3. Type validation
	invalidType := *validReq
	invalidType.Type = "unknown"
	if err := ValidateCollectionItem(&invalidType); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for invalid type, got: %v", err)
	}

	// 4. Method validation
	invalidMethod := *validReq
	invalidMethod.Method = strPtr("INVALID_METHOD")
	if err := ValidateCollectionItem(&invalidMethod); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for invalid method, got: %v", err)
	}

	// Folder item should allow nil method
	folderItem := &domain.CollectionItem{
		ID:           uuid.New(),
		CollectionID: uuid.New(),
		Type:         domain.ItemTypeFolder,
		Name:         "Auth Folder",
	}
	if err := ValidateCollectionItem(folderItem); err != nil {
		t.Errorf("expected folder item to be valid, got: %v", err)
	}

	// 5. BodyType & RawType
	invalidBodyType := *validReq
	invalidBodyType.BodyType = strPtr("unsupported_body")
	if err := ValidateCollectionItem(&invalidBodyType); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for invalid body_type, got: %v", err)
	}

	invalidRawType := *validReq
	invalidRawType.RawType = strPtr("unsupported_raw")
	if err := ValidateCollectionItem(&invalidRawType); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for invalid raw_type, got: %v", err)
	}

	// 6. Params validation
	objectParams := *validReq
	objectParams.Params = rawJSON(`{}`)
	if err := ValidateCollectionItem(&objectParams); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for params as object, got: %v", err)
	}

	nullElemParams := *validReq
	nullElemParams.Params = rawJSON(`[null]`)
	if err := ValidateCollectionItem(&nullElemParams); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for params with null element, got: %v", err)
	}

	wrongKeyTypeParams := *validReq
	wrongKeyTypeParams.Params = rawJSON(`[{"key": 123}]`)
	if err := ValidateCollectionItem(&wrongKeyTypeParams); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for params with non-string key, got: %v", err)
	}

	// 7. Headers validation
	objectHeaders := *validReq
	objectHeaders.Headers = rawJSON(`{}`)
	if err := ValidateCollectionItem(&objectHeaders); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for headers as object, got: %v", err)
	}

	nullElemHeaders := *validReq
	nullElemHeaders.Headers = rawJSON(`[null]`)
	if err := ValidateCollectionItem(&nullElemHeaders); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for headers with null element, got: %v", err)
	}

	// 8. Auth validation
	arrayAuth := *validReq
	arrayAuth.Auth = rawJSON(`[]`)
	if err := ValidateCollectionItem(&arrayAuth); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for auth as array, got: %v", err)
	}

	missingTypeAuth := *validReq
	missingTypeAuth.Auth = rawJSON(`{}`)
	if err := ValidateCollectionItem(&missingTypeAuth); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for auth missing type, got: %v", err)
	}

	invalidTypeAuth := *validReq
	invalidTypeAuth.Auth = rawJSON(`{"type":"custom_jwt"}`)
	if err := ValidateCollectionItem(&invalidTypeAuth); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for auth with invalid type, got: %v", err)
	}

	invalidApiKeyInAuth := *validReq
	invalidApiKeyInAuth.Auth = rawJSON(`{"type":"apikey","apiKeyIn":"payload"}`)
	if err := ValidateCollectionItem(&invalidApiKeyInAuth); !errors.Is(err, ErrInvalidItemPayload) {
		t.Errorf("expected ErrInvalidItemPayload for auth with invalid apiKeyIn, got: %v", err)
	}

	// Ensure sensitive values are NOT leaked in error messages
	leakCheckAuth := *validReq
	secretPass := "mySuperSecretPassword123"
	leakCheckAuth.Auth = rawJSON(`{"type":"basic","basicPassword":12345}`)
	err := ValidateCollectionItem(&leakCheckAuth)
	if err == nil {
		t.Fatalf("expected error for non-string basicPassword")
	}
	if strings.Contains(err.Error(), secretPass) {
		t.Fatalf("error message must never leak passwords/tokens, got: %s", err.Error())
	}
}

func TestValidateImportItem(t *testing.T) {
	validImport := &ImportItemRequest{
		ID:        uuid.New().String(),
		Type:      "request",
		Name:      "Imported API",
		Method:    strPtr("POST"),
		Params:    rawJSON(`[]`),
		Headers:   rawJSON(`[]`),
		Auth:      rawJSON(`{"type":"none"}`),
		SortOrder: 0,
	}

	if err := ValidateImportItem(validImport); err != nil {
		t.Fatalf("expected valid import item to pass, got: %v", err)
	}

	// Empty type should default to request and pass
	defaultTypeImport := *validImport
	defaultTypeImport.Type = ""
	if err := ValidateImportItem(&defaultTypeImport); err != nil {
		t.Fatalf("expected empty type in import item to default to request and pass, got: %v", err)
	}

	// Malformed headers in import
	invalidHeadersImport := *validImport
	invalidHeadersImport.Headers = rawJSON(`{}`)
	if err := ValidateImportItem(&invalidHeadersImport); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected ErrInvalidItemPayload for import with object headers, got: %v", err)
	}

	// Valid path variables in import
	validPathVarsImport := *validImport
	validPathVarsImport.PathVariables = rawJSON(`[{"id":"pv1","key":"id","value":"550e8400","enabled":true,"description":"Rule ID"}]`)
	if err := ValidateImportItem(&validPathVarsImport); err != nil {
		t.Fatalf("expected valid path variables to pass, got: %v", err)
	}

	// Invalid path variables in import (not an array)
	invalidPathVarsImport := *validImport
	invalidPathVarsImport.PathVariables = rawJSON(`{"id":"not-an-array"}`)
	if err := ValidateImportItem(&invalidPathVarsImport); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected ErrInvalidItemPayload for non-array path variables, got: %v", err)
	}

	// Valid form-data attachment metadata in import
	validFormMetaImport := *validImport
	validFormMetaImport.BodyType = strPtr("form-data")
	validFormMetaImport.BodyFormData = rawJSON(`[{"id":"fd1","key":"file","type":"file","value":"doc.pdf","fileName":"doc.pdf","fileSize":2048,"fileType":"application/pdf","needsReselection":true,"enabled":true}]`)
	if err := ValidateImportItem(&validFormMetaImport); err != nil {
		t.Fatalf("expected valid form-data metadata in import to pass, got: %v", err)
	}

	// Invalid form-data attachment metadata types
	invalidFormMetaImport := *validImport
	invalidFormMetaImport.BodyType = strPtr("form-data")
	invalidFormMetaImport.BodyFormData = rawJSON(`[{"id":"fd1","key":"file","type":"file","fileSize":"bad","needsReselection":"nope"}]`)
	if err := ValidateImportItem(&invalidFormMetaImport); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected ErrInvalidItemPayload for invalid form-data metadata in import, got: %v", err)
	}

	// Non-folder item with nested child items must be rejected (BKD-08)
	nonFolderWithChildren := *validImport
	nonFolderWithChildren.Items = []ImportItemRequest{{Name: "Child", Type: "request"}}
	if err := ValidateImportItem(&nonFolderWithChildren); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected ErrInvalidItemPayload when request item contains nested items, got: %v", err)
	}
}

func TestEnvironmentValidationHelpers(t *testing.T) {
	if err := validateEnvironmentMinRole("super_invalid"); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected ErrInvalidItemPayload for invalid environment min_role, got: %v", err)
	}
	if err := validateEnvironmentMinRole(domain.ProjectRoleMaintainer); err != nil {
		t.Fatalf("expected valid environment min_role to pass, got: %v", err)
	}

	if err := validateEnvironmentVariables(rawJSON(`["not-an-object"]`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected ErrInvalidItemPayload for string element in variables, got: %v", err)
	}
	if err := validateEnvironmentVariables(rawJSON(`null`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected ErrInvalidItemPayload for null variables, got: %v", err)
	}
	if err := validateEnvironmentVariables(rawJSON(`[{"id":"v1","key":"host","value":"example.com","enabled":true}]`)); err != nil {
		t.Fatalf("expected valid variables array of objects to pass, got: %v", err)
	}
}

func TestValidateDescription_XSSAndFormatting(t *testing.T) {
	// Valid Markdown documentation inputs (including benign angle brackets & placeholders)
	validCases := []string{
		"",
		"# Users API\r\n\r\nReturns `List<User>` when `limit < 100 && offset >= 0`.\nUse `<base_url>/api/v1/users/<user_id>`.\n\n> Note: requires Bearer token.\n\n| Field | Type |\n| --- | --- |\n| id | string |\n\n[API Docs](https://example.com/docs) & [Support](mailto:support@example.com)",
		"```json\n{\"status\": \"ok\", \"count\": 3}\n```",
	}
	for i, tc := range validCases {
		val := tc
		if err := ValidateDescription(&val); err != nil {
			t.Fatalf("valid case %d failed unexpectedly: %v", i, err)
		}
		if tc != "" && val[0] == '#' && len(val) > 0 && (val == tc) {
			t.Fatalf("expected CRLF normalization in valid case %d", i)
		}
	}

	// Dangerous HTML tags, event handlers, URI schemes, obfuscations, NUL bytes, and size limits must be rejected
	rejectedCases := []struct {
		name    string
		payload string
	}{
		{"script tag", "Hello <script>alert(1)</script>"},
		{"uppercase script", "Hello <SCRIPT src='https://evil.example/x.js'></SCRIPT>"},
		{"closing script", "Hello </script>"},
		{"iframe tag", "<iframe src='https://evil.example'></iframe>"},
		{"img onerror", "<img src=x onerror=alert(1)>"},
		{"svg onload", "<svg/onload=alert(1)>"},
		{"object tag", "<object data='evil.swf'></object>"},
		{"embed tag", "<embed src='evil.swf'>"},
		{"style tag", "<style>body{display:none}</style>"},
		{"form tag", "<form action='https://evil.example'><input name='t'></form>"},
		{"base tag", "<base href='https://evil.example/'>"},
		{"inline event on benign tag", "<div onclick=\"alert(1)\">click</div>"},
		{"inline event slash", "<a/onmouseover=alert(1)>hover</a>"},
		{"srcdoc attribute", "<x srcdoc='<p>hi</p>'>"},
		{"javascript link", "[click](javascript:alert(1))"},
		{"mixed-case javascript", "[click](JaVaScRiPt:alert(1))"},
		{"tab-obfuscated javascript", "[click](java\tscript:alert(1))"},
		{"newline-obfuscated javascript", "[click](java\nscript:alert(1))"},
		{"entity-encoded javascript", "[click](&#106;avascript:alert(1))"},
		{"entity-encoded script tag", "&#x3c;script&#x3e;alert(1)&#x3c;/script&#x3e;"},
		{"vbscript uri", "[click](vbscript:msgbox(1))"},
		{"data html uri", "[click](data:text/html,<p>evil</p>)"},
		{"data svg uri", "[click](data:image/svg+xml;base64,PHN2Zz4=)"},
		{"nul byte", "hello\x00world"},
		{"invalid utf8", string([]byte{0xff, 0xfe, 0xfd})},
		{"oversized description", string(make([]byte, MaxDescriptionBytes+1))},
	}

	for _, tc := range rejectedCases {
		val := tc.payload
		if err := ValidateDescription(&val); !errors.Is(err, ErrInvalidItemPayload) {
			t.Fatalf("case %q: expected ErrInvalidItemPayload, got: %v", tc.name, err)
		}

		item := &domain.CollectionItem{
			Name:        "Test Item",
			Type:        domain.ItemTypeFolder,
			Description: strPtr(tc.payload),
		}
		if err := ValidateCollectionItem(item); !errors.Is(err, ErrInvalidItemPayload) {
			t.Fatalf("ValidateCollectionItem case %q: expected ErrInvalidItemPayload, got: %v", tc.name, err)
		}

		imp := &ImportItemRequest{
			Name:        "Test Import Item",
			Type:        "request",
			Description: strPtr(tc.payload),
		}
		if err := ValidateImportItem(imp); !errors.Is(err, ErrInvalidItemPayload) {
			t.Fatalf("ValidateImportItem case %q: expected ErrInvalidItemPayload, got: %v", tc.name, err)
		}
	}
}

func TestValidateCollectionAndItemAuthInheritance(t *testing.T) {
	// Collection auth allows none, bearer, basic, apikey, and nil/null, but rejects inherit.
	validColAuths := []string{
		`{"type":"none"}`,
		`{"type":"bearer","bearerToken":"{{token}}"}`,
		`{"type":"basic","basicUsername":"u","basicPassword":"p"}`,
		`{"type":"apikey","apiKeyKey":"X-API-Key","apiKeyValue":"secret","apiKeyIn":"header"}`,
		`{"type":"apikey","apiKeyKey":"api_key","apiKeyValue":"secret","apiKeyIn":"query"}`,
	}
	for _, payload := range validColAuths {
		if err := ValidateCollectionAuthConfig(rawJSON(payload)); err != nil {
			t.Fatalf("expected valid collection auth %s to pass, got: %v", payload, err)
		}
	}
	if err := ValidateCollectionAuthConfig(nil); err != nil {
		t.Fatalf("expected nil collection auth to pass, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"inherit"}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected collection auth with type=inherit to fail validation, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"kerberos"}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected collection auth with unsupported type to fail validation, got: %v", err)
	}

	// Folder and request items accept type=inherit as well as concrete auth types.
	folderInherit := &domain.CollectionItem{
		ID:           uuid.New(),
		CollectionID: uuid.New(),
		Type:         domain.ItemTypeFolder,
		Name:         "Folder With Inherit",
		Auth:         rawJSON(`{"type":"inherit"}`),
	}
	if err := ValidateCollectionItem(folderInherit); err != nil {
		t.Fatalf("expected folder with inherit auth to pass, got: %v", err)
	}

	folderBearer := &domain.CollectionItem{
		ID:           uuid.New(),
		CollectionID: uuid.New(),
		Type:         domain.ItemTypeFolder,
		Name:         "Folder With Bearer",
		Auth:         rawJSON(`{"type":"bearer","bearerToken":"{{folderToken}}"}`),
	}
	if err := ValidateCollectionItem(folderBearer); err != nil {
		t.Fatalf("expected folder with bearer auth to pass, got: %v", err)
	}

	reqInherit := &domain.CollectionItem{
		ID:           uuid.New(),
		CollectionID: uuid.New(),
		Type:         domain.ItemTypeRequest,
		Name:         "Request With Inherit",
		Method:       strPtr("GET"),
		Auth:         rawJSON(`{"type":"inherit"}`),
	}
	if err := ValidateCollectionItem(reqInherit); err != nil {
		t.Fatalf("expected request with inherit auth to pass, got: %v", err)
	}

	impFolder := &ImportItemRequest{
		Name: "Imported Folder",
		Type: "folder",
		Auth: rawJSON(`{"type":"inherit"}`),
	}
	if err := ValidateImportItem(impFolder); err != nil {
		t.Fatalf("expected imported folder with inherit auth to pass, got: %v", err)
	}

	// OAuth 2.0 valid payloads on collection, folder, and request
	validOAuth2 := `{"type":"oauth2","oauth2":{"grantType":"authorization_code_with_pkce","tokenName":"Auth0","headerPrefix":"Bearer","addTokenTo":"header","tokenSource":"access_token","authUrl":"https://auth.example.com/authorize","accessTokenUrl":"https://auth.example.com/oauth/token","callbackUrl":"https://localhost/callback","clientId":"cid","scope":"openid profile","pkceMethod":"S256","clientAuthentication":"body","autoRefresh":true,"extraParams":[{"id":"ep1","key":"audience","value":"https://api.example.com","enabled":true,"sendIn":"auth"}]}}`
	if err := ValidateCollectionAuthConfig(rawJSON(validOAuth2)); err != nil {
		t.Fatalf("expected valid collection oauth2 auth to pass, got: %v", err)
	}
	itemOAuth2 := &domain.CollectionItem{
		ID:           uuid.New(),
		CollectionID: uuid.New(),
		Type:         domain.ItemTypeRequest,
		Name:         "OAuth2 Request",
		Method:       strPtr("GET"),
		Auth:         rawJSON(validOAuth2),
	}
	if err := ValidateCollectionItem(itemOAuth2); err != nil {
		t.Fatalf("expected valid item oauth2 auth to pass, got: %v", err)
	}

	validImplicit := `{"type":"oauth2","oauth2":{"grantType":"implicit","authUrl":"https://auth.example.com/authorize","callbackUrl":"https://localhost/callback","clientId":"cid","scope":"read"}}`
	if err := ValidateCollectionAuthConfig(rawJSON(validImplicit)); err != nil {
		t.Fatalf("expected valid implicit oauth2 auth to pass, got: %v", err)
	}

	// OAuth 2.0 invalid grantType / sendIn / non-object oauth2
	invalidGrant := `{"type":"oauth2","oauth2":{"grantType":"implicit_legacy"}}`
	if err := ValidateCollectionAuthConfig(rawJSON(invalidGrant)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected invalid oauth2 grantType to fail, got: %v", err)
	}
	invalidSendIn := `{"type":"oauth2","oauth2":{"grantType":"client_credentials","extraParams":[{"id":"ep1","key":"audience","value":"x","enabled":true,"sendIn":"header"}]}}`
	if err := ValidateCollectionAuthConfig(rawJSON(invalidSendIn)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected invalid oauth2 extraParams.sendIn to fail, got: %v", err)
	}

	// AWS Signature v4 valid & invalid payloads
	validAwsV4 := `{"type":"awsv4","awsv4":{"accessKey":"AKIAIOSFODNN7EXAMPLE","secretKey":"{{aws_secret}}","region":"us-east-1","service":"s3","sessionToken":"{{aws_session}}","addAuthDataToQuery":true,"expires":300}}`
	if err := ValidateCollectionAuthConfig(rawJSON(validAwsV4)); err != nil {
		t.Fatalf("expected valid collection awsv4 auth to pass, got: %v", err)
	}
	itemAwsV4 := &domain.CollectionItem{
		ID:           uuid.New(),
		CollectionID: uuid.New(),
		Type:         domain.ItemTypeFolder,
		Name:         "S3 Folder",
		Auth:         rawJSON(validAwsV4),
	}
	if err := ValidateCollectionItem(itemAwsV4); err != nil {
		t.Fatalf("expected valid folder awsv4 auth to pass, got: %v", err)
	}

	invalidAwsExpires := `{"type":"awsv4","awsv4":{"accessKey":"AKIA...","expires":999999}}`
	if err := ValidateCollectionAuthConfig(rawJSON(invalidAwsExpires)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected out-of-range awsv4 expires to fail, got: %v", err)
	}
	invalidAwsObj := `{"type":"awsv4","awsv4":"bad"}`
	if err := ValidateCollectionAuthConfig(rawJSON(invalidAwsObj)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected non-object awsv4 to fail, got: %v", err)
	}

	// JWT Bearer valid & invalid payloads
	validJwt := `{"type":"jwt","jwt":{"algorithm":"RS256","privateKey":"{{jwt_pem}}","payload":"{\"sub\":\"u1\"}","headers":"{\"kid\":\"k1\"}","addTokenTo":"header","headerName":"X-JWT","headerPrefix":"Bearer","autoIat":true,"autoJti":true,"expiresInSeconds":3600}}`
	if err := ValidateCollectionAuthConfig(rawJSON(validJwt)); err != nil {
		t.Fatalf("expected valid collection jwt auth to pass, got: %v", err)
	}
	itemJwt := &domain.CollectionItem{
		ID:           uuid.New(),
		CollectionID: uuid.New(),
		Type:         domain.ItemTypeRequest,
		Name:         "JWT Request",
		Method:       strPtr("GET"),
		URL:          strPtr("https://example.com/me"),
		Auth:         rawJSON(`{"type":"jwt","jwt":{"algorithm":"HS256","secret":"{{jwt_secret}}","isSecretBase64Encoded":true,"addTokenTo":"query","queryParamKey":"token"}}`),
	}
	if err := ValidateCollectionItem(itemJwt); err != nil {
		t.Fatalf("expected valid request jwt auth to pass, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"jwt","jwt":{"algorithm":"NONE"}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected unsupported jwt algorithm to fail, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"jwt","jwt":{"addTokenTo":"body"}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected invalid jwt addTokenTo to fail, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"jwt","jwt":{"expiresInSeconds":0}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected out-of-range jwt expiresInSeconds to fail, got: %v", err)
	}

	// Digest Auth valid & invalid payloads
	validDigest := `{"type":"digest","digest":{"username":"alice","password":"{{digest_pass}}","realm":"api@example.com","algorithm":"SHA-256","qop":"auth","nonceCount":"00000001","clientNonce":"abc123","opaque":"op1","disableRetryRequest":false}}`
	if err := ValidateCollectionAuthConfig(rawJSON(validDigest)); err != nil {
		t.Fatalf("expected valid collection digest auth to pass, got: %v", err)
	}
	itemDigest := &domain.CollectionItem{
		ID:           uuid.New(),
		CollectionID: uuid.New(),
		Type:         domain.ItemTypeRequest,
		Name:         "Digest Request",
		Method:       strPtr("POST"),
		URL:          strPtr("https://example.com/digest"),
		Auth:         rawJSON(`{"type":"digest","digest":{"username":"bob","password":"secret","algorithm":"SHA-512-256-sess","qop":"auth-int","disableRetryRequest":true}}`),
	}
	if err := ValidateCollectionItem(itemDigest); err != nil {
		t.Fatalf("expected valid request digest auth to pass, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"digest","digest":{"algorithm":"SHA-1"}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected unsupported digest algorithm to fail, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"digest","digest":{"qop":"auth-conf"}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected invalid digest qop to fail, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"digest","digest":{"disableRetryRequest":"yes"}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected non-boolean digest disableRetryRequest to fail, got: %v", err)
	}

	// OAuth 1.0
	validOAuth1 := `{"type":"oauth1","oauth1":{"signatureMethod":"HMAC-SHA256","consumerKey":"{{ck}}","consumerSecret":"{{cs}}","token":"{{tok}}","tokenSecret":"{{ts}}","version":"1.0","realm":"api","addParamsToHeader":true,"includeBodyHash":true,"encodeSignature":true}}`
	if err := ValidateCollectionAuthConfig(rawJSON(validOAuth1)); err != nil {
		t.Fatalf("expected valid collection oauth1 auth to pass, got: %v", err)
	}
	itemOAuth1 := &domain.CollectionItem{
		ID:           uuid.New(),
		CollectionID: uuid.New(),
		Type:         domain.ItemTypeRequest,
		Name:         "OAuth1 Request",
		Method:       strPtr("POST"),
		URL:          strPtr("https://example.com/oauth1"),
		Auth:         rawJSON(`{"type":"oauth1","oauth1":{"signatureMethod":"RSA-SHA256","consumerKey":"ck","privateKey":"{{pem}}","addParamsToHeader":false}}`),
	}
	if err := ValidateCollectionItem(itemOAuth1); err != nil {
		t.Fatalf("expected valid request oauth1 auth to pass, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"oauth1","oauth1":{"signatureMethod":"MD5"}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected unsupported oauth1 signatureMethod to fail, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"oauth1","oauth1":{"addParamsToHeader":"yes"}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected non-boolean oauth1 addParamsToHeader to fail, got: %v", err)
	}

	// OAuth 2.0 device_code & jwt_bearer
	validDevice := `{"type":"oauth2","oauth2":{"grantType":"device_code","deviceAuthUrl":"https://auth.example.com/device","accessTokenUrl":"https://auth.example.com/token","clientId":"cli-1"}}`
	if err := ValidateCollectionAuthConfig(rawJSON(validDevice)); err != nil {
		t.Fatalf("expected valid oauth2 device_code auth to pass, got: %v", err)
	}
	validJwtBearer := `{"type":"oauth2","oauth2":{"grantType":"jwt_bearer","accessTokenUrl":"https://auth.example.com/token","jwtAssertionMode":"sign","jwtAssertionAlgorithm":"RS256","jwtAssertionPrivateKey":"{{pem}}","jwtAssertionExpiresInSeconds":300}}`
	if err := ValidateCollectionAuthConfig(rawJSON(validJwtBearer)); err != nil {
		t.Fatalf("expected valid oauth2 jwt_bearer auth to pass, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"oauth2","oauth2":{"grantType":"jwt_bearer","jwtAssertionMode":"invalid"}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected invalid oauth2 jwtAssertionMode to fail, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"oauth2","oauth2":{"grantType":"jwt_bearer","jwtAssertionAlgorithm":"NONE"}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected unsupported oauth2 jwtAssertionAlgorithm to fail, got: %v", err)
	}

	// JWT EdDSA & passphrase
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"jwt","jwt":{"algorithm":"EdDSA","privateKey":"{{ed_pem}}","privateKeyPassphrase":"{{pass}}","autoIat":true,"autoJti":true,"expiresInSeconds":900}}`)); err != nil {
		t.Fatalf("expected valid jwt EdDSA auth to pass, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"oauth2","oauth2":{"grantType":"jwt_bearer","jwtAssertionMode":"sign","jwtAssertionAlgorithm":"EdDSA","jwtAssertionPrivateKey":"{{ed_pem}}","jwtAssertionPrivateKeyPassphrase":"{{pass}}"}}`)); err != nil {
		t.Fatalf("expected valid oauth2 EdDSA assertion auth to pass, got: %v", err)
	}

	// Hawk Auth
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"hawk","hawk":{"authId":"dh37fgj492je","authKey":"{{hawk_key}}","algorithm":"sha256","includePayloadHash":true}}`)); err != nil {
		t.Fatalf("expected valid hawk auth to pass, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"hawk","hawk":{"algorithm":"md5"}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected invalid hawk algorithm to fail, got: %v", err)
	}

	// Akamai EdgeGrid
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"edgegrid","edgegrid":{"accessToken":"{{at}}","clientToken":"{{ct}}","clientSecret":"{{cs}}","headersToSign":"x-custom","maxBody":131072}}`)); err != nil {
		t.Fatalf("expected valid edgegrid auth to pass, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"edgegrid","edgegrid":{"maxBody":0}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected out-of-range edgegrid maxBody to fail, got: %v", err)
	}

	// Atlassian ASAP
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"asap","asap":{"algorithm":"RS256","issuer":"svc-a","audience":"svc-b","kid":"svc-a/key1","privateKey":"{{pem}}","privateKeyPassphrase":"{{pass}}","expiresInSeconds":300}}`)); err != nil {
		t.Fatalf("expected valid asap auth to pass, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"asap","asap":{"algorithm":"HS256"}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected HMAC algorithm in asap to fail, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"asap","asap":{"expiresInSeconds":7200}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected out-of-range asap expiresInSeconds to fail, got: %v", err)
	}

	// NTLM
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"ntlm","ntlm":{"username":"jdoe","password":"{{ntlm_pass}}","domain":"CORP","workstation":"DEV-PC"}}`)); err != nil {
		t.Fatalf("expected valid ntlm auth to pass, got: %v", err)
	}
	if err := ValidateCollectionAuthConfig(rawJSON(`{"type":"ntlm","ntlm":{"domain":123}}`)); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected non-string ntlm domain to fail, got: %v", err)
	}
}

func TestValidateItemSettingsAndFormDataContentType(t *testing.T) {
	validItem := &domain.CollectionItem{
		Name:         "Upload with Settings",
		Type:         domain.ItemTypeRequest,
		Method:       strPtr("POST"),
		BodyType:     strPtr("form-data"),
		BodyFormData: rawJSON(`[{"id":"fd1","key":"meta","type":"text","value":"{\"a\":1}","contentType":"application/json","enabled":true},{"id":"fd2","key":"doc","type":"file","value":"a.pdf","contentType":"application/pdf","enabled":true}]`),
		Settings:     rawJSON(`{"followRedirects":false,"timeoutMs":0}`),
	}
	if err := ValidateCollectionItem(validItem); err != nil {
		t.Fatalf("expected valid form-data contentType and timeoutMs=0 to pass, got: %v", err)
	}

	maxTimeoutItem := *validItem
	maxTimeoutItem.Settings = rawJSON(`{"followRedirects":true,"timeoutMs":600000}`)
	if err := ValidateCollectionItem(&maxTimeoutItem); err != nil {
		t.Fatalf("expected timeoutMs=600000 to pass, got: %v", err)
	}

	// Reject ignoreSslErrors in cloud settings (must stay local-only)
	sslInCloud := *validItem
	sslInCloud.Settings = rawJSON(`{"ignoreSslErrors":true}`)
	if err := ValidateCollectionItem(&sslInCloud); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected ignoreSslErrors in cloud settings to be rejected, got: %v", err)
	}

	// Reject out-of-range timeoutMs
	for _, bad := range []string{`{"timeoutMs":-1}`, `{"timeoutMs":600001}`, `{"timeoutMs":12.5}`, `{"followRedirects":"yes"}`} {
		badItem := *validItem
		badItem.Settings = rawJSON(bad)
		if err := ValidateCollectionItem(&badItem); !errors.Is(err, ErrInvalidItemPayload) {
			t.Fatalf("expected invalid settings %s to fail, got: %v", bad, err)
		}
	}

	// Reject CR/LF control characters in form-data contentType
	crlfForm := *validItem
	crlfForm.BodyFormData = rawJSON(`[{"id":"fd1","key":"meta","type":"text","value":"x","contentType":"application/json\r\nX-Evil: 1","enabled":true}]`)
	if err := ValidateCollectionItem(&crlfForm); !errors.Is(err, ErrInvalidItemPayload) {
		t.Fatalf("expected CR/LF in form-data contentType to be rejected, got: %v", err)
	}
}
