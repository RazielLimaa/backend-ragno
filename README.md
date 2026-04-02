# Ragno Backend

Backend em `Fastify + Prisma + TypeScript` para o painel administrativo da Ragno.

## O que ja vem pronto

- Login admin com JWT
- CRUD de categorias
- CRUD de produtos
- Cadastro de tamanhos por produto
- Upload de imagens de produto
- Controle da homepage/vitrine pelo painel admin
- Pagina de lookbook com cards gerenciados pelo painel admin
- Fluxo de compra via WhatsApp com mensagem automatica
- Registro dos pedidos gerados pelo WhatsApp
- Dashboard com KPIs de vendas e estoque
- Bootstrap seguro para criar um unico admin
- Dados sensiveis do admin protegidos no banco

## Fluxo de compra

1. O frontend lista produtos pela API publica.
2. Quando o cliente clicar em comprar, o frontend chama `POST /store/orders/whatsapp`.
3. A API cria um pedido com codigo proprio, monta a mensagem e devolve a `whatsappUrl`.
4. O frontend redireciona o cliente para essa URL.
5. O admin acompanha o pedido no dashboard e muda o status para `CONTACTED`, `CONFIRMED` ou `CANCELLED`.
6. Ao confirmar um pedido com tamanho controlado por estoque, o sistema da baixa no estoque automaticamente.

## Variaveis de ambiente

Use o arquivo `.env.example` como base.

- `DATABASE_URL`: conexao do PostgreSQL
- `CORS_ORIGIN`: origens permitidas para o frontend, separadas por virgula
- `JWT_ACCESS_SECRET`: segredo do token de acesso
- `JWT_REFRESH_SECRET`: mantido para compatibilidade de configuracao
- `UPLOAD_DIR`: pasta local de upload das imagens
- `MAX_UPLOAD_FILE_SIZE_MB`: limite por imagem enviada pelo admin, em MB
- `ADMIN_NAME`: nome do admin inicial
- `ADMIN_EMAIL`: email do primeiro admin
- `ADMIN_PASSWORD`: senha do primeiro admin
- `ADMIN_SETUP_KEY`: chave unica para bootstrap via API
- `ADMIN_DATA_ENCRYPTION_KEY`: chave para criptografar dados sensiveis do admin
- `ADMIN_LOOKUP_SECRET`: segredo para hash de busca do email do admin
- `WHATSAPP_ADMIN_PHONE`: numero que vai receber as mensagens do checkout
- `LOW_STOCK_THRESHOLD`: limite para alerta de estoque baixo no dashboard

## Scripts

- `npm run dev`
- `npm run build`
- `npm run start`
- `npm run prisma:generate`
- `npm run prisma:push`
- `npm run prisma:migrate:deploy`
- `npm run prisma:seed`

## Setup rapido

1. Instale as dependencias com `npm install`
2. Configure o `.env` usando [`.env.example`](C:/Users/oslim/Desktop/backend-ragno/.env.example) como base
3. Gere o client do Prisma com `npm run prisma:generate`
4. Aplique o schema no banco com `npm run prisma:push`
5. Crie o admin inicial com `npm run prisma:seed`
6. Suba a API com `npm run dev`

## Deploy na Render

Arquivos adicionados para deploy:

- [render.yaml](C:/Users/oslim/Desktop/backend-ragno/render.yaml)
- [.node-version](C:/Users/oslim/Desktop/backend-ragno/.node-version)
- [prisma/migrations](C:/Users/oslim/Desktop/backend-ragno/prisma/migrations)

Fluxo recomendado:

1. Crie um banco PostgreSQL na Render.
2. Copie a connection string que a Render fornecer para o banco.
3. Crie o web service a partir deste repositorio.
4. No web service, defina `DATABASE_URL` com a URL exata fornecida pela Render.
5. Preencha no painel da Render os secrets obrigatorios:
   - `JWT_ACCESS_SECRET`
   - `JWT_REFRESH_SECRET`
   - `ADMIN_SETUP_KEY`
   - `ADMIN_DATA_ENCRYPTION_KEY`
   - `ADMIN_LOOKUP_SECRET`
   - `WHATSAPP_ADMIN_PHONE`
   - `ADMIN_NAME`
   - `ADMIN_EMAIL`
   - `ADMIN_PASSWORD`
6. Deixe a Render executar:
   - build: `npm install && npm run build`
   - pre-deploy: `npm run prisma:migrate:deploy`
   - start: `npm start`
7. Depois do primeiro deploy, se quiser garantir o admin inicial manualmente, rode uma vez `npm run prisma:seed` como one-off job ou shell command na Render.
8. Mantenha o disco persistente configurado no service, porque uploads de produtos, banners e lookbook sao armazenados localmente no caminho `/var/data/uploads`.

Observacoes importantes para producao:

- Em producao, prefira `prisma migrate deploy` e nao `prisma db push`.
- Use exatamente a `DATABASE_URL` da Render, sem inventar parametros manualmente.
- Nao suba o `.env` real para o git.
- O endpoint de health check para a Render e `GET /healthz`.
- Nao remova o persistent disk da Render, ou voce perdera arquivos de upload apos restart/redeploy.

## Rotas principais

### Publicas

- `GET /healthz`
- `GET /store/homepage`
- `GET /store/lookbook`
- `GET /store/categories`
- `GET /store/products`
- `GET /store/products/:slug`
- `POST /store/orders/whatsapp`

### Admin auth

- `POST /admin/auth/bootstrap`
- `POST /admin/auth/login`
- `POST /admin/auth/refresh`
- `GET /admin/auth/me`
- `POST /admin/auth/logout`

### Admin catalogo

- `GET /admin/categories`
- `POST /admin/categories`
- `PATCH /admin/categories/reorder`
- `PATCH /admin/categories/:id`
- `DELETE /admin/categories/:id`
- `GET /admin/lookbook`
- `POST /admin/lookbook`
- `POST /admin/lookbook/:entryId/image`
- `PATCH /admin/lookbook/:entryId`
- `PATCH /admin/lookbook/reorder`
- `DELETE /admin/lookbook/:entryId`
- `GET /admin/products`
- `POST /admin/products`
- `PATCH /admin/products/:id`
- `DELETE /admin/products/:id`
- `POST /admin/products/:id/images`
- `DELETE /admin/products/:id/images/:imageId`
- `PATCH /admin/products/:id/images/reorder`
- `POST /admin/products/:id/sizes`
- `PATCH /admin/products/:id/sizes/:sizeId`
- `DELETE /admin/products/:id/sizes/:sizeId`

Observacoes de seguranca para upload:

- Uploads de produto, vitrine e lookbook exigem autenticacao admin.
- O backend aceita apenas `image/jpeg`, `image/png` e `image/webp`.
- O nome final do arquivo nao usa a extensao enviada pelo cliente; ele e gerado no servidor com base no MIME type validado.
- O tamanho maximo por imagem pode ser controlado por `MAX_UPLOAD_FILE_SIZE_MB` e o padrao atual e `70`.

### Admin pedidos e dashboard

- `GET /admin/orders`
- `GET /admin/orders/:id`
- `PATCH /admin/orders/:id`
- `GET /admin/dashboard/overview`

### Admin homepage

- `GET /admin/storefront/homepage`
- `POST /admin/storefront/homepage/banners`
- `POST /admin/storefront/homepage/banners/:bannerId/image`
- `PATCH /admin/storefront/homepage/banners/:bannerId`
- `PATCH /admin/storefront/homepage/banners/reorder`
- `DELETE /admin/storefront/homepage/banners/:bannerId`
- `PUT /admin/storefront/homepage/featured-products`

## Exemplo de criacao de pedido por WhatsApp

```json
POST /store/orders/whatsapp
{
  "productId": "uuid-do-produto",
  "productSizeId": "uuid-do-tamanho",
  "quantity": 1,
  "customerName": "Cliente Ragno",
  "customerPhone": "11999999999"
}
```

Resposta:

```json
{
  "order": {
    "id": "uuid",
    "code": "RGN-AB12CD34",
    "status": "PENDING"
  },
  "whatsappUrl": "https://wa.me/5511999999999?text=...",
  "whatsappMessage": "Ola, quero comprar este produto da Ragno..."
}
```
