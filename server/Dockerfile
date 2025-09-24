FROM node:20-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 build-essential && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm i --omit=dev
COPY src ./src
EXPOSE 3000
CMD ["node","src/index.js"]
