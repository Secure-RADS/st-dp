# Local checks that fail before a target reaches AWS. Include after the including Makefile's first target.
# require-csav-key needs KEY_PATH.
.PHONY: require-csav-key require-docker-arm64

require-csav-key:
	@test -s "$(KEY_PATH)" || { echo "SSH key not found at $(KEY_PATH). Run 'make csav-key' from the repository root to create it, or copy the existing csav-key private key there." >&2; exit 1; }

# docker build uses the current context's builder, not the one selected with docker buildx use.
require-docker-arm64:
	@docker info >/dev/null 2>&1 || { echo "Docker daemon is not reachable. Start Docker and retry." >&2; exit 1; }
	@docker buildx version >/dev/null 2>&1 || { echo "Docker buildx is not available. Install the buildx plugin and retry." >&2; exit 1; }
	@docker buildx inspect --bootstrap "$${BUILDX_BUILDER:-$$(docker context show)}" 2>/dev/null | grep -q 'linux/arm64' || { echo "Docker cannot build linux/arm64 images. Install emulation with 'docker run --privileged --rm tonistiigi/binfmt --install arm64' and retry." >&2; exit 1; }
