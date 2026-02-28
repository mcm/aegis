FROM node:22-alpine
WORKDIR /app

# Install dependencies
COPY package.json package-lock.json ./
RUN npm ci

# Copy all source files
COPY . .

# Build the Next.js app
RUN npm run build

EXPOSE 3000

# Run DB migrations then start the custom server
CMD ["sh", "-c", "npx drizzle-kit migrate && npx tsx server.ts"]
