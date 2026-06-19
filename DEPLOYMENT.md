# GitHub Pages Deployment Guide

This guide explains how to deploy ModelBench to GitHub Pages.

## Prerequisites

- A GitHub account
- This repository pushed to GitHub
- GitHub Pages enabled in repository settings

## Automatic Deployment

The repository includes a GitHub Actions workflow (`.github/workflows/deploy.yml`) that automatically builds and deploys the app to GitHub Pages whenever you push to the `main` branch.

### Setup Steps

1. **Push your code to GitHub:**
   ```bash
   git push origin main
   ```

2. **Enable GitHub Pages:**
   - Go to your repository on GitHub
   - Click **Settings** → **Pages**
   - Under "Build and deployment":
     - Source: **GitHub Actions**
   - Click **Save**

3. **Enable GitHub Actions:**
   - Go to **Settings** → **Actions** → **General**
   - Under "Workflow permissions":
     - Select **Read and write permissions**
     - Check **Allow GitHub Actions to create and approve pull requests**
   - Click **Save**

4. **Trigger the deployment:**
   - The workflow runs automatically on every push to `main`
   - Or manually trigger it: **Actions** tab → **Deploy to GitHub Pages** → **Run workflow**

5. **Access your deployed app:**
   - After the workflow completes (2-3 minutes), your app will be live at:
   - `https://<your-username>.github.io/benchmark-lab/`

## How It Works

### Production vs Development

The app behaves differently in production (GitHub Pages) vs development:

**Development (`npm run dev`):**
- Uses the Vite dev proxy at `/api/proxy`
- Proxy forwards API calls to avoid CORS issues
- Runs on `http://localhost:3000`

**Production (GitHub Pages):**
- Makes **direct API calls** from the browser
- No proxy needed (modern LLM APIs support CORS)
- Served as static files from GitHub Pages

### API Key Security

- API keys are **never** logged or persisted
- Keys are stored only in browser memory (localStorage)
- Keys are sent directly to the LLM provider (OpenAI, etc.)
- GitHub Pages never sees your API keys

### Supported APIs

The following APIs work well with direct browser calls:
- ✅ OpenAI API (`https://api.openai.com/v1`)
- ✅ Most OpenAI-compatible endpoints
- ✅ Anthropic via OpenAI-compatible gateways
- ✅ Azure OpenAI (with CORS enabled)

## Manual Deployment

If you prefer to deploy manually:

```bash
# Build the app
npm run build

# The dist/ folder contains the static files
# Upload dist/ contents to any static hosting service
```

## Troubleshooting

### Workflow fails with "403 Forbidden"
- Check that GitHub Actions has write permissions (see Setup Steps #3)

### App shows 404 errors
- Verify the `base` path in `vite.config.ts` matches your repository name
- Current setting: `base: '/benchmark-lab/'`
- If your repo has a different name, update this line

### API calls fail with CORS errors
- Some LLM providers don't support browser CORS
- Solution: Use an OpenAI-compatible gateway that supports CORS
- Or deploy to a platform with server-side proxy support (Vercel, Netlify)

### Assets not loading
- Check that the base path is correct
- Clear browser cache and hard refresh (Cmd+Shift+R / Ctrl+Shift+R)

## Alternative Hosting

While this guide focuses on GitHub Pages, you can also deploy to:

- **Vercel**: Automatic deployments, edge functions for proxy
- **Netlify**: Similar to Vercel, includes serverless functions
- **Cloudflare Pages**: Fast global CDN, Workers for API proxy
- **AWS S3 + CloudFront**: Enterprise-grade static hosting

For these platforms, you may want to implement a server-side proxy for better API key security.

## Updating the Deployment

Simply push changes to the `main` branch:

```bash
git add .
git commit -m "your changes"
git push origin main
```

The GitHub Actions workflow will automatically rebuild and redeploy.