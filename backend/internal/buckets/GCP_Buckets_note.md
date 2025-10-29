# GCP Buckets Setup Guide

This document outlines the steps to configure Google Cloud Storage (GCS) as the storage backend for the Ascents-Dialog application, enabling multipart uploads and other storage operations.

## Prerequisites

- A Google Cloud Platform (GCP) project with billing enabled.
- `gcloud` CLI installed and authenticated (`gcloud auth login`).
- A service account with appropriate permissions.

## Step 1: Create a GCS Bucket

1. Create a bucket in GCP Console or via CLI:
   ```bash
   gcloud storage buckets create gs://your-bucket-name --location=us-central1
   ```
   - Replace `your-bucket-name` with a unique name (e.g., `dialog-main`).
   - Choose a location close to your users for better performance.

## Step 2: Create a Service Account

1. Create a service account:
   ```bash
   gcloud iam service-accounts create ascents-dialog-sa --description="Service account for Ascents-Dialog storage" --display-name="Ascents-Dialog SA"
   ```

2. Grant necessary permissions:
   ```bash
   gcloud projects add-iam-policy-binding YOUR_PROJECT_ID --member="serviceAccount:ascents-dialog-sa@YOUR_PROJECT_ID.iam.gserviceaccount.com" --role="roles/storage.objectAdmin"
   ```
   - Replace `YOUR_PROJECT_ID` with your GCP project ID.
   - This role allows full control over objects in the bucket.

3. Generate and download the JSON key:
   ```bash
   gcloud iam service-accounts keys create gcp.json --iam-account=ascents-dialog-sa@YOUR_PROJECT_ID.iam.gserviceaccount.com
   ```
   - Place `gcp.json` in the `backend/` directory (next to `.env`).

## Step 3: Configure CORS for Multipart Uploads

Frontend uploads to GCS signed URLs require CORS headers. Create a `cors.json` file:

```json
[
  {
    "origin": ["https://your-frontend-domain.com", "http://localhost:5173"],
    "method": ["PUT"],
    "responseHeader": ["Content-Type", "Authorization", "ETag"],
    "maxAgeSeconds": 3600
  }
]
```

- Replace `https://your-frontend-domain.com` with your production domain.
- Include `http://localhost:5173` for local development.
- **Important**: Include `"ETag"` in `responseHeader` to allow the frontend to receive ETags for multipart upload parts (fixes "No ETag received" errors).

Apply CORS to the bucket:
```bash
gcloud storage buckets update gs://your-bucket-name --cors-file=cors.json
```

## Step 4: Update Environment Variables

In `backend/.env`, set:

```env
STORAGE_PROVIDER=gcp
GCP_BUCKET=your-bucket-name
GCP_CREDENTIALS_FILE=gcp.json
```

- Ensure `GCP_CREDENTIALS_FILE` points to the absolute path if not in the backend directory.

## Step 5: Test the Setup

1. Run backend tests: `cd backend && go test ./...`
2. Start the server and attempt an upload from the frontend.
3. Check GCS Console for uploaded files and verify CORS allows PUT requests.

## Troubleshooting

- **CORS Errors**: Ensure CORS is configured correctly and propagated (may take a few minutes).
- **Permission Denied**: Verify service account key and IAM roles.
- **Authentication Issues**: Set `GOOGLE_APPLICATION_CREDENTIALS=gcp.json` if needed.
- **Multipart Uploads**: Ensure the bucket allows multipart operations (default behavior).
- **"No ETag received for part X" Errors**: Confirm `"ETag"` is included in the CORS `responseHeader` array. GCS returns ETags in PUT responses, but CORS blocks them if not specified.

## Security Notes

- Never commit `gcp.json` to version control.
- Use least-privilege IAM roles in production.
- Rotate service account keys periodically.
- Restrict CORS origins to trusted domains only.

For more details, refer to [GCP Storage Documentation](https://cloud.google.com/storage/docs).