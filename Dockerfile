FROM node:22-alpine AS build

WORKDIR /app

ARG KEYSTATIC_STORAGE_KIND=local
ARG PUBLIC_KEYSTATIC_GITHUB_APP_SLUG
ENV KEYSTATIC_STORAGE_KIND=$KEYSTATIC_STORAGE_KIND
ENV PUBLIC_KEYSTATIC_GITHUB_APP_SLUG=$PUBLIC_KEYSTATIC_GITHUB_APP_SLUG

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:22-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist

USER node
EXPOSE 8080
CMD ["node", "./dist/server/entry.mjs"]
