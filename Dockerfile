FROM node:24-slim

# Do not let Puppeteer download its own Chrome; we use the system Chromium
ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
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
COPY server/package*.json ./
RUN npm ci --omit=dev

# Copy the app code
COPY server/ /app/server/
COPY public/ /app/public/

# Uploads folder must be writable by the "node" user
RUN mkdir -p /app/server/uploads && chown -R node:node /app/server/uploads

EXPOSE 3000
USER node
CMD ["sh", "-c", "node scripts/migrate.js && node app.js"]