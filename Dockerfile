# Hosted mode: one stateless HTTP server, each caller sends their own Flatkey key.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY bin ./bin
COPY src ./src
ENV PORT=3000
EXPOSE 3000
USER node
CMD ["node", "bin/flatkey-mcp.js", "--http"]
