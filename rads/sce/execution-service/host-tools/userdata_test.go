package main

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

const userdataTemplate = "../userdata.sh.tmpl"

func shellFunction(t *testing.T, name string) string {
	t.Helper()
	script, err := os.ReadFile(userdataTemplate)
	if err != nil {
		t.Fatal(err)
	}
	body := regexp.MustCompile(`(?ms)^` + name + `\(\) \{$.*?^\}$`).Find(script)
	if body == nil {
		t.Fatalf("%s has no function %s", userdataTemplate, name)
	}
	return string(body)
}

func TestUserdataReportsSubjectAccessFailure(t *testing.T) {
	tests := []struct {
		name      string
		tool      string
		wantError string
	}{
		{"a queued run emits nothing", "#!/bin/bash\ncat >/dev/null\n", ""},
		{"a rejected run", "#!/bin/bash\ncat >/dev/null\necho 'rejected: \"409\"' >&2\nexit 1\n", `rejected: "409"`},
		{"an outdated binary", "#!/bin/bash\necho 'unknown command \"subject-access\"' >&2\nexit 2\n", `unknown command "subject-access"`},
		{"a missing binary", "", "No such file"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dir := t.TempDir()
			tool, event := filepath.Join(dir, "tool"), filepath.Join(dir, "event.json")
			if tt.tool != "" {
				if err := os.WriteFile(tool, []byte(tt.tool), 0o755); err != nil {
					t.Fatal(err)
				}
			}
			script := strings.Join([]string{
				"set -euo pipefail",
				`curl() { while [ "$1" != -d ]; do shift; done; printf '%s' "$2" > "$EVENT_FILE"; }`,
				shellFunction(t, "emit_subject_access_failed"),
				shellFunction(t, "log_subject_access"),
				"log_subject_access || true",
				"echo run-continued",
			}, "\n")
			cmd := exec.Command("bash", "-c", script)
			cmd.Env = append(os.Environ(), "TOOLS_BIN="+tool, "EVENT_FILE="+event, `SUBJECT_IDS=["subject-1"]`,
				"ALGORITHM_ID=algorithm", "RUN_ID=run", "LOG_HOST=log.test", "TELEMETRY_HOST=telemetry.test")
			out, err := cmd.Output()
			if err != nil || !strings.Contains(string(out), "run-continued") {
				t.Fatalf("logging stopped the run: %v, output %q", err, out)
			}

			raw, err := os.ReadFile(event)
			if tt.wantError == "" {
				if err == nil {
					t.Fatalf("unexpected event %s", raw)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			var got struct {
				RunID, Event string
				Detail       struct{ Error string }
			}
			if err := json.Unmarshal(raw, &got); err != nil {
				t.Fatalf("%v: %s", err, raw)
			}
			if got.Event != "subject-access-failed" || got.RunID != "run" || !strings.Contains(got.Detail.Error, tt.wantError) {
				t.Errorf("unexpected event %s", raw)
			}
		})
	}
}
