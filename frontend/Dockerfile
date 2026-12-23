FROM node:22.15.1-bookworm-slim AS build
WORKDIR /app
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
ARG VITE_DEMO_LOGIN_ENABLED=0
ENV VITE_DEMO_LOGIN_ENABLED=$VITE_DEMO_LOGIN_ENABLED
# Unfinished features stay hidden unless a build turns them on.
ARG VITE_TRY_ON_ENABLED=0
ARG VITE_WALLET_TOPUP_ENABLED=0
ENV VITE_TRY_ON_ENABLED=$VITE_TRY_ON_ENABLED VITE_WALLET_TOPUP_ENABLED=$VITE_WALLET_TOPUP_ENABLED
RUN npm run build
FROM caddy:2.10.0-alpine
COPY --from=build /app/dist /srv
COPY frontend/Caddyfile /etc/caddy/Caddyfile
