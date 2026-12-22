package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	sharedlog "github.com/Secure-RADS/st-dp/packages/go-common/log"
)

func TestLogSubjectAccessReportsFailure(t *testing.T) {
	tests := []struct {
		name   string
		status int
		events int
	}{
		{"a queued run emits nothing", http.StatusAccepted, 0},
		{"a rejected run emits subject-access-failed", http.StatusConflict, 1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var events []map[string]any
			server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/subject-access" {
					w.WriteHeader(tt.status)
					return
				}
				body, _ := io.ReadAll(r.Body)
				var event map[string]any
				if err := json.Unmarshal(body, &event); err != nil {
					t.Error(err)
				}
				events = append(events, event)
			}))
			defer server.Close()
			client := &sharedlog.Client{Host: strings.TrimPrefix(server.URL, "https://"), HTTPClient: server.Client()}

			logSubjectAccess(client, client, "algorithm", "run", []string{"subject-1", "subject-2"})

			if len(events) != tt.events {
				t.Fatalf("got %d events, want %d", len(events), tt.events)
			}
			if tt.events == 0 {
				return
			}
			detail := events[0]["detail"].(map[string]any)
			if events[0]["event"] != "subject-access-failed" || events[0]["runId"] != "run" {
				t.Errorf("unexpected event %v", events[0])
			}
			if detail["subjects"] != 2.0 || !strings.Contains(detail["error"].(string), "409") {
				t.Errorf("unexpected detail %v", detail)
			}
		})
	}
}
