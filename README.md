# Lego Tracker

A playful single-page app for tracking LEGO builds across `To Do`, `In Progress`,
and `Done`, with a separate wishlist view for future sets.

## Features

- Jira-style board with drag-and-drop column moves
- Separate wishlist page with priorities and notes
- Live LEGO set search with names, set numbers, piece counts, and images
- Local persistence through `localStorage`
- Bright LEGO-inspired visual system built with React and Vite

## Data source

The app uses LEGO's public catalog search endpoint:

- `https://services.slingshot.lego.com/api/v4/lego_historic_product_read/_search`

It is queried directly from the browser with the same catalog API key currently
used by `lego.com`, and returns product metadata plus image URLs.

Rebrickable was also evaluated, but its documented API requires authentication,
so the live in-browser integration here uses LEGO's catalog service instead.

## Getting started

```bash
npm install
npm run dev
```

Then open the local Vite URL shown in the terminal.

## Checks

```bash
npm run lint
npm run build
```
