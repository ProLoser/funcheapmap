FROM apify/actor-node:24-slim
RUN npm install --no-package-lock --no-audit --no-fund cheerio@1.1.2
COPY --chown=myuser:myuser crawler.js ./crawler.js
COPY --chown=myuser:myuser apify/main.cjs ./apify/main.cjs
CMD ["node", "apify/main.cjs"]
