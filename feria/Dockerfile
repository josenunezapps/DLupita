FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json server.js ./
COPY static ./static
RUN mkdir -p /app/data && chown -R node:node /app
USER node
ENV HOST=0.0.0.0 PORT=3000 DATA_DIR=/app/data
EXPOSE 3000
CMD ["node","server.js"]
