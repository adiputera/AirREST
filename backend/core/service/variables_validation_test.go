package service

import (
	"encoding/json"
	"testing"
)

func TestValidateVariablesArray(t *testing.T) {
	t.Run("accepts nil and valid array of variable objects", func(t *testing.T) {
		if err := ValidateVariablesArray(nil); err != nil {
			t.Fatalf("expected nil variables to pass, got %v", err)
		}
		valid := json.RawMessage(`[{"id":"v1","key":"baseUrl","value":"https://example.com","initialValue":"https://example.com","enabled":true}]`)
		if err := ValidateVariablesArray(&valid); err != nil {
			t.Fatalf("expected valid variables array to pass, got %v", err)
		}
		empty := json.RawMessage(`[]`)
		if err := ValidateVariablesArray(&empty); err != nil {
			t.Fatalf("expected empty variables array to pass, got %v", err)
		}
	})

	t.Run("rejects non-array and non-object entries", func(t *testing.T) {
		cases := []json.RawMessage{
			json.RawMessage(`{}`),
			json.RawMessage(`"invalid"`),
			json.RawMessage(`null`),
			json.RawMessage(`[null]`),
			json.RawMessage(`["str"]`),
			json.RawMessage(`[123]`),
		}
		for _, raw := range cases {
			rawCopy := raw
			if err := ValidateVariablesArray(&rawCopy); err == nil {
				t.Fatalf("expected validation error for %s", string(raw))
			}
		}
	})
}
