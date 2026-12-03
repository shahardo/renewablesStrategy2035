# Israel Renewables Strategy 2035 — Dashboard

A Hebrew-language (RTL) fullstack tracking dashboard for Israel's renewable energy plan.
Tracks progress across **6 strategic initiatives** toward a **26 GW target by 2035**.

## Quick start

```bash
npm install
npm start          # production  →  http://localhost:3000
npm run dev        # dev (auto-reload via nodemon)
```

## Pages

| URL | Description |
|-----|-------------|
| `/` | Overview dashboard — KPIs, capacity tracks, 6 initiative cards |
| `/initiative/:slug` | Initiative detail — policy actions, milestone timeline, breakdown |

Valid slugs: `dualuse` · `agrovoltaics` · `landsystems` · `gridnstorage` · `govleadership` · `technologies`

## REST API

| Endpoint | Returns |
|----------|---------|
| `GET /api/dashboard` | Overview KPIs + capacity track data |
| `GET /api/initiatives` | All 6 initiatives with computed stats |
| `GET /api/initiatives/:slug` | Single initiative with computed stats |

Computed fields added at request time: `counts` (done/progress/early/none), `avgPct` (average policy completion %), `breakdown` (chart data for the policy breakdown bars).

## Project structure

```
├── server.js            Express app + routes
├── data/
│   └── data.json        Single source of truth for all dashboard data
├── views/
│   ├── dashboard.ejs    Overview page template
│   ├── initiative.ejs   Initiative detail template
│   └── 404.ejs
├── public/
│   └── dashboard-styles.css
└── staticsite/          Original static HTML files (reference only)
```

## Data model

All content lives in `data/data.json`. The top-level shape is:

```json
{
  "dashboard": { "kpis": [...], "capacityTracks": [...] },
  "initiatives": [...]
}
```

Each initiative has `id`, `title`, `subtitle`, `icon`, colors, `type` (`"gw"` or `"infra"`),
`detailKpis`, `actions` (with `status` + `pct` per step), and `milestones`.

## Tech stack

- **Runtime**: Node.js
- **Framework**: Express 4
- **Templates**: EJS
- **CSS**: Hand-crafted, RTL, dark-mode-aware CSS variables
- **Icons**: [Tabler Icons](https://tabler.io/icons) webfont via CDN
- **Fonts**: Heebo (Hebrew) + DM Sans via Google Fonts

## Deploying to Google Cloud Run

The [Dockerfile](Dockerfile) packages the Express app (production deps only, runs as non-root, listens on `$PORT`).
The workflow [.github/workflows/cloud-run.yml](.github/workflows/cloud-run.yml) runs the tests on every push/PR and, on
pushes to `main`, builds the image, pushes it to Artifact Registry and deploys it to Cloud Run
(scale-to-zero, max 2 instances, 256 Mi). Authentication is keyless via Workload Identity Federation – no JSON key is stored in GitHub.

Cloud Run's free tier still requires a project with billing enabled.

Try the image locally: `docker build -t renewables . && docker run --rm -p 8080:8080 renewables` → http://localhost:8080

One-time setup (replace `PROJECT_ID` and `OWNER/REPO`):

```bash
PROJECT_ID=PROJECT_ID; REGION=us-central1; REPO=OWNER/REPO
gcloud services enable run.googleapis.com artifactregistry.googleapis.com iamcredentials.googleapis.com --project $PROJECT_ID

# Image registry
gcloud artifacts repositories create renewables --repository-format=docker --location=$REGION --project $PROJECT_ID

# Deployer service account
gcloud iam service-accounts create github-deployer --project $PROJECT_ID
SA=github-deployer@$PROJECT_ID.iam.gserviceaccount.com
for ROLE in roles/run.admin roles/artifactregistry.writer roles/iam.serviceAccountUser; do
  gcloud projects add-iam-policy-binding $PROJECT_ID --member serviceAccount:$SA --role $ROLE
done

# Let GitHub Actions of this repo (only) impersonate it
gcloud iam workload-identity-pools create github --location=global --project $PROJECT_ID
gcloud iam workload-identity-pools providers create-oidc github-repo --location=global \
  --workload-identity-pool=github --project $PROJECT_ID \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition="assertion.repository=='$REPO'"
PROJECT_NUMBER=$(gcloud projects describe $PROJECT_ID --format='value(projectNumber)')
gcloud iam service-accounts add-iam-policy-binding $SA --project $PROJECT_ID \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO"

echo "GCP_WIF_PROVIDER=projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/github-repo"
echo "GCP_SERVICE_ACCOUNT=$SA"
```

Then add these **repository variables** (Settings → Secrets and variables → Actions → Variables):
`GCP_PROJECT_ID`, `GCP_WIF_PROVIDER`, `GCP_SERVICE_ACCOUNT` (values from the commands above), and optionally
`GCP_REGION` (default `us-central1`), `CLOUD_RUN_SERVICE` (default `renewables-strategy-2035`), `AR_REPOSITORY` (default `renewables`;
must match the Artifact Registry repo created above). Push to `main` and the service URL appears in the workflow log.
