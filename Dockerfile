FROM node:22-alpine
WORKDIR /app
COPY package.json server.js ./
COPY docs ./docs
RUN mkdir /data && chown node:node /data
USER node
ENV PORT=8080 DATA=/data/reports.json
EXPOSE 8080
CMD ["node", "server.js"]
