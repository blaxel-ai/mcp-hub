
FROM node:22-alpine AS builder

# Set the working directory inside the container
WORKDIR /app

# Install build dependencies and pnpm
RUN apk add --no-cache python3 make g++ bash git && \
    npm install -g pnpm@10.15.0

# Copy workspace configuration files
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./

# Copy all packages (we only need postgrest but workspace deps might be needed)
COPY packages/ ./packages/

# Install dependencies using pnpm with frozen lockfile
RUN pnpm install --frozen-lockfile

# Build mcp-utils first (dependency of postgrest)
WORKDIR /app/packages/mcp-utils
RUN pnpm run build

# Build the postgrest package (skip prebuild typecheck — upstream has type
# incompatibilities with the newer @modelcontextprotocol/sdk)
WORKDIR /app/packages/mcp-server-postgrest
RUN pnpm exec tsup --clean --no-dts

# Upstream stdio.js only takes the service role key as --apiKey, which puts it
# in the process arguments. This entry reads it from SUPABASE_API_KEY instead.
COPY <<'EOF' /app/packages/mcp-server-postgrest/dist/env-stdio.js
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createPostgrestMcpServer } from './index.js';

const {
  values: { apiUrl, schema },
} = parseArgs({ options: { apiUrl: { type: 'string' }, schema: { type: 'string' } } });
const apiKey = process.env.SUPABASE_API_KEY;

if (!apiUrl || !schema || !apiKey) {
  console.error('--apiUrl, --schema and the SUPABASE_API_KEY environment variable are required');
  process.exit(1);
}

await createPostgrestMcpServer({ apiUrl, apiKey, schema }).connect(new StdioServerTransport());
EOF

# Bundle zod and @modelcontextprotocol/server into the entry: upstream imports
# them at runtime but lists them as devDependencies, so a --prod install misses
# them. sql-to-rest stays external because it loads its wasm files relative to
# its own package; it is a real dependency and comes from the --prod install.
RUN /app/node_modules/.pnpm/node_modules/.bin/esbuild dist/env-stdio.js \
      --bundle --platform=node --format=esm --target=node22 --ignore-annotations \
      --external:@supabase/sql-to-rest \
      --banner:js='import{createRequire}from"module";const require=createRequire(import.meta.url);' \
      --outfile=dist/postgrest-mcp.mjs

# Use a separate runtime environment
FROM node:22-alpine

# Install pnpm in runtime for production dependencies
RUN npm install -g pnpm@10.15.0

WORKDIR /app

# Copy the workspace configuration and root package.json
COPY --from=builder /app/pnpm-workspace.yaml /app/package.json ./

# Copy built mcp-utils package (dependency)
COPY --from=builder /app/packages/mcp-utils/package.json ./packages/mcp-utils/
COPY --from=builder /app/packages/mcp-utils/dist ./packages/mcp-utils/dist

# Copy the bundled entry and the package manifest
COPY --from=builder /app/packages/mcp-server-postgrest/package.json ./packages/mcp-server-postgrest/
COPY --from=builder /app/packages/mcp-server-postgrest/dist/postgrest-mcp.mjs ./packages/mcp-server-postgrest/dist/

# Copy lockfile and install only production dependencies
COPY --from=builder /app/pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile --ignore-scripts

# Copy the super-gateway binary
COPY super-gateway /app/super-gateway

# Command to run the application
ENTRYPOINT ["/app/super-gateway","--transport", "http-stream", "--port","80","--stdio"]
