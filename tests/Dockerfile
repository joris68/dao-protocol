FROM client AS client-test
RUN npm run build && npm run lint && npm test

FROM transformer AS integration
USER root
COPY --from=kubo /usr/local/bin/ipfs /usr/local/bin/ipfs
COPY --from=access /usr/local/bin/node /usr/local/bin/node
COPY --from=access /app/ /app/
COPY TransformationService/test_protocol.py .
USER 65534
ENV HOME=/tmp
RUN --network=none node --test ../local/github.test.mjs && python -m unittest -v

FROM scratch AS checks
COPY --from=client-test /app/client/dist/index.html /client.html
COPY --from=integration /app/TransformationService/test_protocol.py /test_protocol.py
