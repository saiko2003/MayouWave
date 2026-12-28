FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN node scripts/build-main.mjs server
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production MIGRATIONS_DIR=/app/migrations
COPY --from=build /app/dist/server ./
COPY server/migrations ./migrations
USER node
EXPOSE 8787
CMD ["node", "main.mjs"]
