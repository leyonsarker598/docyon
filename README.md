# Image to PDF

A minimal, responsive web utility that generates clean, high-resolution A4 PDF documents from uploaded images or authorized public Facebook posts.

Uploaded images are processed **entirely in your browser** using `pdf-lib` and the Canvas API—your files never leave your device.

## Features

- **Two Simple Input Modes**
  - **From Facebook Post**: Uses the official **Meta Graph API** (server-side route with strict URL validation and allowlisted Meta CDN image proxy). Never scrapes private pages or bypasses platform restrictions.
  - **Upload Images**: Drag-and-drop zone and multi-file picker supporting `JPG`/`JPEG`, `PNG`, and `WEBP` (up to 25 MB per image).
- **Combined Workflow**: Append uploaded images even after extracting images from Facebook.
- **Interactive Preview & Ordering**: Responsive thumbnail grid with drag-and-drop reordering (`@dnd-kit`, pointer/touch/keyboard accessible), page number badges, individual removal, and two-step clear all.
- **High-Quality Client-Side PDF Engine**:
  - One image per PDF page.
  - Automatic A4 portrait or landscape orientation based on each image's dimensions.
  - Centered contain-fit scaling with consistent margins (no distortion, stretching, cropping, or overflow).
  - Preserves original JPEG and PNG bytes losslessly when EXIF orientation is normal.
  - Parses and corrects EXIF orientation (`2–8`) automatically via Canvas API.
  - Handles `WEBP` cleanly while preserving transparency as PNG and encoding opaque photos at high quality (`0.95` JPEG).
  - Live progress bar and graceful per-image error recovery.
- **Custom PDF Filename**: Pre-filled with `Image_Collection_YYYY-MM-DD.pdf`, automatically sanitized, and always saved with `.pdf`.
- **Memory Safe**: Allocates and revokes object URLs and closes bitmaps/canvases cleanly after use.

## Tech Stack

- **Framework**: Next.js 15 (App Router)
- **Language**: TypeScript
- **Styling**: Tailwind CSS v4
- **Icons**: Lucide React
- **PDF Generation**: `pdf-lib`
- **Drag & Drop**: `@dnd-kit/core`, `@dnd-kit/sortable`

## Getting Started

### 1. Install dependencies

```bash
npm install
```

### 2. Optional: Configure Facebook Graph API

Manual image uploading works immediately with **no environment variables**.

To enable automatic image extraction from authorized public Facebook posts:

1. Create a Meta app at [developers.facebook.com](https://developers.facebook.com/).
2. Generate a valid Page Access Token or authorized User Access Token with the required permissions (e.g., `pages_read_engagement`, `pages_read_user_content`).
3. Copy `.env.example` to `.env.local` and add your server-side credentials:

```bash
cp .env.example .env.local
```

```env
FACEBOOK_ACCESS_TOKEN=your_meta_graph_api_token
FACEBOOK_GRAPH_API_VERSION=v21.0
```

> **Note**: Never expose access tokens with a `NEXT_PUBLIC_` prefix. If a post is private, restricted, deleted, uses an unsupported link format (e.g., `/share/...` or `pfbid...`), or the server has no API token configured, the app clearly explains the limitation and guides the user to upload the images manually.

### 3. Run the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 4. Build for production

```bash
npm run build
npm run start
```

## Project Structure

```text
src/
├── app/
│   ├── api/facebook/
│   │   ├── fetch-images/route.ts   # Official Meta Graph API handler
│   │   ├── image-proxy/route.ts    # SSRF-safe Meta CDN image proxy
│   │   └── status/route.ts         # Safe config status endpoint
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx
├── components/
│   ├── FacebookCard.tsx
│   ├── Header.tsx
│   ├── ImagePreviewGrid.tsx
│   ├── ImageToPdfApp.tsx
│   ├── PdfExportCard.tsx
│   ├── SortableImageItem.tsx
│   ├── Toast.tsx
│   └── UploadCard.tsx
├── lib/
│   ├── facebook-url.ts             # URL parser & Meta CDN allowlist
│   ├── filename.ts                 # Default naming & sanitization
│   ├── image-validation.ts         # Format/size checks & EXIF parser
│   ├── pdf-generator.ts            # Client-side A4 PDF engine
│   └── utils.ts
└── types/
    └── image.ts
```

## Privacy & Security

- Uploaded images are never sent to any backend server.
- Meta Graph API credentials stay strictly server-side.
- The image proxy route enforces HTTPS, allowlists official Meta CDN domains (`*.fbcdn.net`, `*.fbsbx.com`, `*.facebook.com`), rejects redirects, checks content types, and enforces a 25 MB size cap.
