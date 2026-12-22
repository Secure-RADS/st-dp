package log

import (
	"compress/gzip"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"
)

type capturedRequest struct {
	header http.Header
	body   string
}

func logService(t *testing.T, statuses ...int) (*Client, *[]capturedRequest) {
	t.Helper()
	backoff := subjectAccessBackoff
	subjectAccessBackoff = time.Millisecond
	t.Cleanup(func() { subjectAccessBackoff = backoff })

	var requests []capturedRequest
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		w.WriteHeader(statuses[min(len(requests), len(statuses)-1)])
		requests = append(requests, capturedRequest{r.Header, string(body)})
	}))
	t.Cleanup(server.Close)
	return &Client{
		Host:       strings.TrimPrefix(server.URL, "https://"),
		HTTPClient: server.Client(),
		Token:      func() string { return "attested" },
	}, &requests
}

func uuids(n int) []string {
	ids := make([]string, n)
	for i := range ids {
		var b [16]byte
		rand.Read(b[:])
		ids[i] = fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
	}
	return ids
}

func TestSendSubjectAccessSendsEveryIDInOneRequest(t *testing.T) {
	client, requests := logService(t, http.StatusAccepted)
	ids := uuids(150_000)
	if err := client.SendSubjectAccess("algorithm", "run", ids); err != nil {
		t.Fatal(err)
	}
	if len(*requests) != 1 {
		t.Fatalf("sent %d requests, want 1", len(*requests))
	}
	request := (*requests)[0]
	if got := request.header.Get("Content-Type"); got != "application/gzip" {
		t.Errorf("content type %q", got)
	}
	if got := request.header.Get("Authorization"); got != "Bearer attested" {
		t.Errorf("authorization %q", got)
	}

	zr, err := gzip.NewReader(strings.NewReader(request.body))
	if err != nil {
		t.Fatal(err)
	}
	var payload struct{ DataSubjectIDs []string }
	if err := json.NewDecoder(zr).Decode(&payload); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(payload.DataSubjectIDs, ids) {
		t.Error("ids changed in transit")
	}
	t.Logf("150K UUIDs compress to %d bytes", len(request.body))
}

func TestSendSubjectAccessRetries(t *testing.T) {
	tests := []struct {
		name     string
		statuses []int
		requests int
		wantErr  bool
	}{
		{"recovers from a server error", []int{503, 202}, 2, false},
		{"recovers from throttling", []int{429, 408, 202}, 3, false},
		{"gives up after three server errors", []int{500}, 3, true},
		{"does not retry a conflict", []int{409}, 1, true},
		{"does not retry an oversized body", []int{413}, 1, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			client, requests := logService(t, tt.statuses...)
			err := client.SendSubjectAccess("algorithm", "run", uuids(3))
			if (err != nil) != tt.wantErr {
				t.Errorf("err = %v, wantErr %v", err, tt.wantErr)
			}
			if len(*requests) != tt.requests {
				t.Errorf("sent %d requests, want %d", len(*requests), tt.requests)
			}
			for _, request := range *requests {
				if request.body != (*requests)[0].body {
					t.Error("a retry changed the payload, so log-service would answer 409")
				}
			}
		})
	}
}

func TestSendSubjectAccessSizeLimit(t *testing.T) {
	client, requests := logService(t, http.StatusAccepted)
	if err := client.SendSubjectAccess("algorithm", "run", uuids(205_000)); err != nil {
		t.Errorf("205K data subjects: %v", err)
	}
	err := client.SendSubjectAccess("algorithm", "run", uuids(212_000))
	if err == nil || !strings.Contains(err.Error(), "byte limit") {
		t.Errorf("212K data subjects: err = %v, want the size limit", err)
	}
	if len(*requests) != 1 {
		t.Errorf("sent %d requests, want only the one under the limit", len(*requests))
	}
}
