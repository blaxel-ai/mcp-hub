
FROM node:22-alpine AS builder

# Set the working directory inside the container
WORKDIR /app

# Install build dependencies and pnpm
RUN apk add --no-cache python3 make g++ bash git && \
    npm install -g pnpm@10.15.0

# Copy workspace configuration files
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./

# Copy all packages
COPY packages/ ./packages/

# Install dependencies using pnpm with frozen lockfile
RUN pnpm install --frozen-lockfile

# Build the packages (mcp-utils first, then mcp-server-supabase)
RUN pnpm run build

# Bundle the server into one file. Upstream imports @modelcontextprotocol/server
# and zod at runtime but declares them only as peer and dev dependencies, so a
# --prod install misses them; the bundle needs no node_modules at all.
# --ignore-annotations: the package sets "sideEffects": false, which would let
# esbuild drop chunk imports.
RUN /app/node_modules/.pnpm/node_modules/.bin/esbuild packages/mcp-server-supabase/dist/cli.js \
      --bundle --platform=node --format=esm --target=node22 --ignore-annotations \
      --banner:js='import{createRequire}from"module";const require=createRequire(import.meta.url);' \
      --outfile=/out/supabase-mcp.mjs

# Use a separate runtime environment
FROM node:22-alpine

WORKDIR /app

COPY --from=builder /out/supabase-mcp.mjs /app/supabase-mcp.mjs

# Copy the super-gateway binary
COPY super-gateway /app/super-gateway

# Command to run the application
ENTRYPOINT ["/app/super-gateway","--transport", "http-stream", "--port","80","--stdio"]
