"""Entry point for per-user hermes gateway — not used directly;
spawned by the Next.js process manager (apps/next/src/lib/process-manager)."""

if __name__ == "__main__":
    print("This module is spawned as 'hermes gateway run' by the process manager.")
    print("Use the Next.js app at http://localhost:3000 instead.")
