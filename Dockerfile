FROM node:24-slim

ENV NODE_ENV=production \
    PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    CHROME_PATH=/usr/bin/chromium \
    SOFFICE_PATH=/usr/bin/soffice \
    HOME=/tmp \
    XDG_CONFIG_HOME=/tmp

# LibreOffice (document conversion) + Chromium (PDF reports) + fonts
RUN apt-get update && apt-get install -y --no-install-recommends \
      libreoffice-writer \
      libreoffice-impress \
      chromium \
      fonts-dejavu \
      fonts-noto-core \
      fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/server

# Install dependencies first (cached unless package files change)
COPY --chown=node:node server/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy the app code
COPY --chown=node:node server/ /app/server/
COPY --chown=node:node public/ /app/public/

# Uploads folder must be writable by the "node" user
RUN mkdir -p /app/server/uploads && chown -R node:node /app/server/uploads

EXPOSE 3000
USER node
CMD ["sh", "-c", "node scripts/migrate.js && node app.js"]
