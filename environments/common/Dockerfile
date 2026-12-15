FROM oven/bun:1-alpine

# Produktionsimagen byggs med NODE_ENV=production och bakar in server-bundlen
# (.output) sa att podden startar direkt. Tilt/dev bygger utan argument och
# hoppar over bygget - dev-servern kor fran kallkoden.
ARG NODE_ENV=development

# Install Python for native modules
RUN apk add --no-cache python3 make g++

WORKDIR /app

COPY src/nuxt/package.json src/nuxt/bun.lock* ./
RUN bun install

COPY src/nuxt/ .
COPY environments/common/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

RUN if [ "$NODE_ENV" = "production" ]; then bun run build; fi

EXPOSE 3000

ENTRYPOINT ["/entrypoint.sh"]
