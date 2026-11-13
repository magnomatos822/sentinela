# Publicador do retrato de crise: busca o retrato cifrado no backend e publica no Firebase Hosting (plano Spark,
# gratuito). Credencial: conta de servico com o papel "Firebase Hosting Admin" em /cred/firebase-sa.json.
FROM node:24-alpine
RUN npm install -g firebase-tools@15.34.1 && npm cache clean --force
WORKDIR /site
COPY firebase.json /site/firebase.modelo.json
COPY public /site/modelo
COPY publicar.sh /publicar.sh
RUN mkdir -p /status && chown -R node:node /site /status
USER node
ENTRYPOINT ["/bin/sh", "/publicar.sh"]
