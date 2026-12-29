FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsup.config.ts ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV GIMIMIND_MCP_HOST=0.0.0.0
ENV GIMIMIND_MCP_PORT=3100
ENV GIMIMIND_MCP_PATH=/mcp,/mcp-server
ENV GIMIMIND_API_BASE_URL=https://mind.zdxblog.cn/api/v1
ENV GIMIMIND_OAUTH_RESOURCE_METADATA_URL=https://mind.zdxblog.cn/.well-known/oauth-protected-resource
ENV GIMIMIND_MCP_MAX_BODY_BYTES=2097152

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

USER node
EXPOSE 3100

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
	CMD node -e "fetch('http://127.0.0.1:' + (process.env.GIMIMIND_MCP_PORT || 3100) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js", "--http"]
