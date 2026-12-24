module sce-unit

go 1.27.0

require (
	github.com/Secure-RADS/st-dp/packages/go-common v0.0.0
	github.com/edgebitio/nitro-enclaves-sdk-go v1.0.0
	github.com/hf/nsm v0.0.0-20220930140112-cd181bd646b9
	github.com/mdlayher/vsock v1.4.0
	golang.org/x/sys v0.51.0
)

replace github.com/Secure-RADS/st-dp/packages/go-common => ../../packages/go-common

require (
	github.com/fxamacker/cbor/v2 v2.10.0 // indirect
	github.com/mdlayher/socket v0.8.0 // indirect
	github.com/x448/float16 v0.8.4 // indirect
	golang.org/x/net v0.65.0 // indirect
	golang.org/x/sync v0.25.0 // indirect
)
