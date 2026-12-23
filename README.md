# GreenLoop — Server

GreenLoop is a smart waste collection and recycling platform. This repository contains the Express and TypeScript backend API.

## Live API

- API base URL: https://assignment-10-cat-0014-server.vercel.app
- Health endpoint: https://assignment-10-cat-0014-server.vercel.app/api/health
- Client: https://assignment-10-cat-0014-client.vercel.app

## Features

- REST API for customers, administrators, and operators
- Better Auth authentication with JWT-based API authorization
- Waste collection request lifecycle and operator assignment
- Notification creation and read-status handling
- SSLCommerz sandbox payment initiation and server-side validation
- Recycling center and waste category management
- Admin and Operator dashboard statistics
- Image upload integration and AI waste assistant

## Tech stack

- Node.js, Express 4, TypeScript
- MongoDB Atlas, Mongoose
- Better Auth and JOSE
- Zod validation
- Helmet, CORS, Morgan
- Cloudinary, Gemini AI, SSLCommerz integrations

## Local setup

Requirements: Node.js and npm, plus a MongoDB database.

```bash
git clone https://github.com/sajaratkhan2929/assignment-10_cat_0014_server.git
cd assignment-10_cat_0014_server
npm install
```

Copy `.env.example` to `.env` and configure the required values:

- Server: `NODE_ENV`, `PORT`, `CLIENT_URL`, `SERVER_URL`
- Database: `MONGODB_URI`
- Authentication: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`
- OAuth (optional): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- Admin seed (if using the seed script): `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_PHONE`
- Integrations: Cloudinary, Gemini AI, and SSLCommerz credentials as needed

For local development, the client normally runs at `http://localhost:3000` and the API at `http://localhost:5000`. Set `CLIENT_URL`, `SERVER_URL`, and `BETTER_AUTH_URL` to match your local configuration.

Run the development server:

```bash
npm run dev
```

## Build and run

```bash
npm run typecheck
npm run build
npm start
```

## Payment safety

The project is configured for SSLCommerz sandbox testing by default. Keep `SSLCOMMERZ_IS_LIVE=false` during testing. Do not commit store credentials, database URIs, OAuth secrets, or other private environment values.

## Related repository

Frontend: https://github.com/sajaratkhan2929/assignment-10_cat_0014_client
