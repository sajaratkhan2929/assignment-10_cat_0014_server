# GreenLoop — Smart Waste Collection & Recycling Platform API

GreenLoop is a smart waste collection and recycling platform. This repository contains the Express and TypeScript REST API used by the Customer, Operator, and Admin applications.

## Live services

- **Backend API:** https://assignment-10-cat-0014-server.vercel.app
- **API health check:** https://assignment-10-cat-0014-server.vercel.app/api/health
- **Frontend:** https://assignment-10-cat-0014-client.vercel.app

## Supported user roles

The API supports exactly three roles:

- **Customer:** manages their own collection requests, profile, notifications, and payments.
- **Operator:** accesses and updates only collection requests assigned to them, including pickup, collection, fee, and recycling workflows.
- **Admin:** manages platform users and operational resources, reviews requests, and assigns Operators.

## Main API capabilities

- Better Auth authentication with email/password and Google OAuth support.
- JWT bearer-token verification and role-based authorization.
- Resource ownership checks for protected operations.
- Customer collection request creation and tracking.
- Admin request approval, rejection, and Operator assignment.
- Operator pickup scheduling, actual weight recording, and final fee calculation.
- Recycling record management and processing status updates.
- Waste category, service area, recycling center, and Operator management.
- Dashboard statistics and MongoDB aggregation.
- In-app notification creation, unread counts, and notification history.
- SSLCommerz payment session creation, server-side transaction verification, and payment records.
- Gemini-powered waste management assistant endpoint.
- ImgBB image upload endpoint.
- Centralized request validation and error handling.

## Technology stack

- **Runtime and API:** Node.js, Express, TypeScript
- **Database:** MongoDB Atlas, Mongoose
- **Authentication:** Better Auth, JOSE, JWT, JWKS
- **Validation:** Zod
- **Security and middleware:** Helmet, CORS, Morgan
- **Image hosting:** ImgBB
- **AI:** Google Gemini API
- **Payment gateway:** SSLCommerz

## Repository

- **Server repository:** https://github.com/sajaratkhan2929/assignment-10_cat_0014_server
- **Client repository:** https://github.com/sajaratkhan2929/assignment-10_cat_0014_client

## Run the server locally

### Requirements
- Node.js
- npm
- MongoDB database (MongoDB Atlas or local MongoDB)

### Installation

```bash
git clone https://github.com/sajaratkhan2929/assignment-10_cat_0014_server.git
cd assignment-10_cat_0014_server
npm install
```

Create a `.env` file in the server project root using `.env.example` as a template.

### Environment variables

| Variable | Purpose |
|---|---|
| `NODE_ENV` | Application environment |
| `PORT` | Local server port |
| `CLIENT_URL` | Allowed frontend origin |
| `SERVER_URL` | Backend origin |
| `MONGODB_URI` | MongoDB connection string |
| `BETTER_AUTH_SECRET` | Better Auth secret |
| `BETTER_AUTH_URL` | Better Auth server URL |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
| `ADMIN_NAME` | Initial Admin name for the seed script |
| `ADMIN_EMAIL` | Initial Admin email for the seed script |
| `ADMIN_PASSWORD` | Initial Admin password for the seed script |
| `ADMIN_PHONE` | Initial Admin phone number for the seed script |
| `IMGBB_API_KEY` | ImgBB image upload API key |
| `GEMINI_API_KEY` | Primary Gemini AI provider API key |\n| `GROQ_API_KEY` | Optional Groq API key used as an AI fallback |\n| `GROQ_MODEL` | Optional Groq model identifier (defaults to `openai/gpt-oss-20b` in the example) |
| `SSLCOMMERZ_STORE_ID` | SSLCommerz store ID |
| `SSLCOMMERZ_STORE_PASSWORD` | SSLCommerz store password |
| `SSLCOMMERZ_IS_LIVE` | Set to `false` for sandbox testing |

Google OAuth and external integration credentials should be configured when those features are used. Never commit real secrets or production credentials.

### Start the development server

```bash
npm run dev
```

The local API runs at http://localhost:5000 when `PORT=5000`.

## Build and run

```bash
npm run typecheck
npm run build
npm start
```

## Payment verification and safety

The project uses SSLCommerz in sandbox mode by default. The backend validates the gateway response before marking a payment as paid and stores the transaction in MongoDB. Keep `SSLCOMMERZ_IS_LIVE=false` during development and testing.

## Image uploads

Image uploads are handled through ImgBB using the `IMGBB_API_KEY` environment variable. Cloudinary is not used in this project.

## AI assistant

The AI waste management assistant uses Google Gemini as its primary provider and can fall back to Groq when configured. Set `GEMINI_API_KEY` on the server, and optionally set `GROQ_API_KEY` and `GROQ_MODEL` for the fallback provider. Do not expose provider keys in the frontend.

## Demo accounts

Admin, Operator, and Customer demo credentials should be provided privately with the assignment submission. Do not publish account passwords in this public repository.
