# Cloud Run image for the Express + EJS dashboard.
FROM node:20-slim

ENV NODE_ENV=production
WORKDIR /app

# Install only runtime dependencies (express, ejs) – cached unless package files change.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# App code: only what server.js needs at runtime.
COPY server.js ./
COPY lib ./lib
COPY data ./data
COPY views ./views
COPY public ./public

# Cloud Run injects PORT (8080 by default); server.js reads it.
ENV PORT=8080
EXPOSE 8080

USER node
CMD ["node", "server.js"]
