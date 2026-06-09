# Namiya Backend

Simple Node.js backend using MySQL.

## Run

```bash
cd backend
npm install
npm run dev
```

Default server: `http://localhost:3001`

Default database connection:

- Database: `namiya_store`
- User: `root`
- Socket: `/tmp/mysql.sock`

The server will auto-create the `letters` table on startup.
It will also auto-create the `admins` table and seed the first admin account.
It also creates `users` for visitor accounts.
The `letters` table now also keeps reply-read state, last-seen time, reply-updated time, and soft-delete time.

## Environment

Copy `.env.example` and adjust for your environment.

Important for deployment:

- `FRONTEND_ORIGIN`
  Set this to your frontend domain, for example `https://your-site.vercel.app`
- `DB_SOCKET`
  Keep this for local MySQL socket usage
  On Railway or other cloud databases, leave it empty and use `DB_HOST` / `DB_PORT`

## Admin Login

- Account: `weicheng`
- Password: `Welson910524941020`

You can override them with environment variables:

- `ADMIN_TOKEN`
- `DB_HOST`
- `DB_PORT`
- `DB_USER`
- `DB_PASSWORD`
- `DB_NAME`
- `DB_SOCKET`
- `FRONTEND_ORIGIN`
- `DEFAULT_ADMIN_ACCOUNT`
- `DEFAULT_ADMIN_PASSWORD`

## API

### Health

`GET /api/health`

### User register

`POST /api/auth/register`

```json
{
  "account": "visitor01",
  "password": "strongpass123"
}
```

### User login

`POST /api/auth/login`

```json
{
  "account": "visitor01",
  "password": "strongpass123"
}
```

### Admin login

`POST /api/admin/login`

```json
{
  "account": "weicheng",
  "password": "Welson910524941020"
}
```

### Create anonymous letter

`POST /api/letters`

```json
{
  "accountName": "匿名旅人",
  "content": "您好，我最近……"
}
```

### Get all letters for admin

`GET /api/admin/letters`

Header:

```txt
Authorization: Bearer namiya-admin-token
```

### Save admin reply

`POST /api/admin/letters/:id/reply`

```json
{
  "reply": "我已經讀完你的來信。"
}
```

### Mark replies as read

`POST /api/letters/read`

```json
{
  "accountName": "visitor01",
  "letterIds": ["letter-id-1", "letter-id-2"]
}
```

### Archive letter

`POST /api/admin/letters/:id/archive`

Header:

```txt
Authorization: Bearer namiya-admin-token
```
