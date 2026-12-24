package main

import (
	"fmt"
	"os"
)

func runResult(args []string) error {
	if len(args) != 7 && len(args) != 8 {
		return fmt.Errorf("usage: run-result <status> <instanceId> <resultPath> <outputPath> <loadPath> <runId> <algorithmId> [error]")
	}
	return writeJSON(runResultPayload(args))
}

func runResultPayload(args []string) map[string]any {
	status, instanceID, resultPath, outputPath, loadPath, runID, algorithmID :=
		args[0], args[1], args[2], args[3], args[4], args[5], args[6]

	payload := map[string]any{
		"runId":       runID,
		"algorithmId": algorithmID,
		"instanceId":  instanceID,
		"status":      "exit:" + status,
		"output":      "",
	}
	if len(args) == 8 {
		payload["diag"] = map[string]string{"error": args[7]}
		return payload
	}
	output := readFile(resultPath)
	if output == "" {
		output = readFile(outputPath)
	}
	payload["output"] = output
	if output == "" {
		payload["diag"] = map[string]string{"dockerLoad": readFile(loadPath)}
	}
	return payload
}

func readFile(path string) string {
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return string(data)
}
