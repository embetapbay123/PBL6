FROM node:22.15.1-bookworm-slim AS build
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY backend/ ./
RUN npm run build
FROM node:22.15.1-bookworm-slim
ARG SOURCE_REVISION=unversioned
LABEL org.opencontainers.image.revision=$SOURCE_REVISION
ARG INSTALL_CHAT_MEDIA=0
RUN if [ "$INSTALL_CHAT_MEDIA" = "1" ]; then apt-get update && apt-get install -y --no-install-recommends ffmpeg util-linux && rm -rf /var/lib/apt/lists/*; fi
WORKDIR /app/backend
ENV NODE_ENV=development
COPY --from=build /app/backend/node_modules ./node_modules
COPY --from=build /app/backend/dist ./dist
COPY backend/catalog-service/migrations ./catalog-service/migrations
COPY backend/commerce-service/migrations ./commerce-service/migrations
COPY backend/identity-store-service/migrations ./identity-store-service/migrations
COPY backend/delivery-service/migrations ./delivery-service/migrations
COPY backend/delivery-service/public ./delivery-service/public
COPY backend/ai-service/migrations ./ai-service/migrations
COPY backend/tests ./tests
COPY backend/jest*.cjs ./
COPY backend/tsconfig.json ./
COPY backend/shared/src ./shared/src
COPY backend/catalog-service/src ./catalog-service/src
COPY backend/commerce-service/src ./commerce-service/src
COPY backend/identity-store-service/src ./identity-store-service/src
COPY backend/delivery-service/src ./delivery-service/src
COPY backend/package.json ./
RUN find /app/backend -type d ! -perm -0555 -exec chmod a+rx {} + \
    && find /app/backend -type f \( ! -perm -0444 -o \( -perm /0111 ! -perm -0111 \) \) -exec chmod a+rX {} +
USER node
CMD ["node","dist/catalog-service/src/main.js"]
