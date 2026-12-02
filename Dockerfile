FROM apify/actor-node:24-slim
COPY --chown=myuser:myuser apify/main.cjs ./apify/main.cjs
CMD ["node", "apify/main.cjs"]
