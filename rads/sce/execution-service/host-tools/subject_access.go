package main

import (
	"encoding/json"
	"fmt"
	"net/url"
	"os"

	sharedlog "github.com/Secure-RADS/st-dp/packages/go-common/log"
)

// logSubjectAccess posts the DSAR trail after the DC app has completed successfully. The ids come from
// the PDM records fetched for this run; they are kept out of records.json.
func logSubjectAccess(args []string) error {
	if len(args) != 3 {
		return fmt.Errorf("usage: subject-access <url> <algorithmId> <runId>")
	}
	endpoint, err := url.Parse(args[0])
	if err != nil {
		return fmt.Errorf("parse log-service url: %w", err)
	}
	if endpoint.Host == "" {
		return fmt.Errorf("log-service url %q has no host", args[0])
	}

	var dataSubjectIDs []string
	if err := json.NewDecoder(os.Stdin).Decode(&dataSubjectIDs); err != nil {
		return fmt.Errorf("parse subject ids: %w", err)
	}
	client := &sharedlog.Client{Host: endpoint.Host}
	return client.SendSubjectAccess(args[1], args[2], dataSubjectIDs)
}
