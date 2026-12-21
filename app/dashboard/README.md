# A2vpn Dashboard

React dashboard for the A2vpn panel.

## Development

Install dependencies and start the development server:

```bash
npm install
npm run dev
```

Set `VITE_BASE_API` in `.env` when the dashboard needs to talk to a panel API
on another origin.

## Production build

```bash
npm run build
```

The production assets are written to `build/` and served by the A2vpn panel.
