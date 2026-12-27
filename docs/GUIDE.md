# TelcoPulse guide

How to run, use, train and host TelcoPulse. For an overview, see the [README](../README.md).

## Start it

You need Python 3.13. On Windows, double-click `start.bat`. It installs what is needed the first time, starts the app and opens http://localhost:8002.

To start it by hand, open a command window in the project folder:

```bash
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
uvicorn src.app:app --port 8000
```

Open http://localhost:8000, and the dashboard opens with sample customers.

**Testing mode is on by default:** there is no login on the computer that runs the app. Other computers still need an account. Before using real customer data, turn login on for everyone and start the app again:

```bash
set TELCOPULSE_LOGIN=on
uvicorn src.app:app --port 8000
```

## The screens

| Screen | What it is for |
| :--- | :--- |
| Dashboard | One question at a time: Where, When, Why, Who to call and What if. Use Next, or click a tab. Click a group or a bar to see only those customers. The More graphs tab has filters, risk by contract and internet type, the customer map, past lists and latest offers |
| Customers at risk | A ranked list with the reasons, a suggested offer and an approve button. "Newly at risk" shows people who were low risk in your last list |
| Call queue | One customer at a time: the offer, what to say, and how the call went. Notes, call-back days and Undo are included |
| Company trends | A moving flow from contract to internet service to risk, the results of each service, what older and newer customers use, and month-by-month changes |
| Campaign planner | Set the calls, budget and call cost. It picks the customers and offers worth the most, and approves them in one step |
| Churn prediction | Sliders, a risk gauge, the reasons as a graph, and a before-and-after offer simulator |
| Analytics and savings | Savings simulator, how long customers stay, and what extra services change |
| Results | Who stayed or left, how each offer did, and why customers left |
| Model performance | Algorithm comparison, SHAP influence, cut-off explorer, fairness check, MLflow runs |
| Report | A page to print or save as PDF, from the dashboard |
| Monitoring | Data drift and service numbers |
| Settings | Training, offer costs, currency, team, API keys |

Every graph has a "Show the numbers" table. The dashboard has no month-by-month trend, because the dataset has no dates. It shows risk by time as a customer instead. Upload a new list each month and "Your lists over time" shows whether risk is rising or falling. In testing mode it opens with the sample customers. Every page has light and dark colours, and each customer has a call script and a message to copy.

Press Ctrl+K on any page to find a customer.

**Comparing two lists.** When both lists have customer IDs, the dashboard's More graphs tab shows who became a risk, who is safe again, and who is no longer listed. Someone who is no longer listed may have left, or may just be missing from the file.

Approving an offer adds the customer to the call queue. Call-backs that are due come first, then the customers with the most money at stake. TelcoPulse does not send messages to customers. A CRM can read approved offers from `GET /api/offers`.

## Customer file

CSV or Excel (.xlsx), one row per customer, up to 20 MB and 100,000 rows.

| Column | Values | Needed |
| :--- | :--- | :--- |
| tenure | Months as a customer | Yes |
| MonthlyCharges | Monthly bill | Yes |
| Contract | Month-to-month, One year, Two year | Yes |
| InternetService | Fiber optic, DSL, No | Yes |
| customerID, name, phone | Shown to the call team | No |
| TechSupport, OnlineSecurity | Yes, No | No, but improves accuracy |
| PaymentMethod | Electronic check, Mailed check, Bank transfer (automatic), Credit card (automatic) | No, but improves accuracy |

If the column names are different, the app asks which is which. Rows it cannot use are left out and listed with the reason.

## The model

**Data.** The public IBM Telco Customer Churn dataset: 7,043 customers, of whom 1,869 (26.5%) left. [Source](https://github.com/IBM/telco-customer-churn-on-icp4d).

**Method.** 20% of customers (1,409) are held back. Four algorithms are compared with 5-fold cross-validation on the other 5,634. The risk cut-offs are also set there. The held-back customers are used once, to measure the final model.

| Algorithm | ROC-AUC | Recall | Precision |
| :--- | :---: | :---: | :---: |
| **LightGBM (in use)** | **0.845** | 0.750 | 0.557 |
| XGBoost | 0.845 | 0.750 | 0.552 |
| Random Forest | 0.844 | 0.750 | 0.557 |
| Logistic Regression | 0.840 | 0.750 | 0.548 |

The first three are nearly tied. LightGBM is ahead by a very small margin.

**Result on the 1,409 held-back customers:** ROC-AUC 0.842, recall 74.3%, precision 54.8%, accuracy 76.9%.

| Risk level | Chance of leaving | Customers | Really left |
| :--- | :---: | :---: | :---: |
| High | 48% or more | 306 | 65% |
| Medium | 32% to 48% | 201 | 40% |
| Low | under 32% | 902 | 11% |

**Design choices**

- Seven inputs are used. Using every column scored about the same, and a short form is easier to fill in.
- Gender, age group and family details are not used, so they never directly affect who gets an offer.
- The model may not lower the risk when a bill goes up, or raise it when a customer has been there longer.
- Reasons come from SHAP values, turned into plain sentences.
- Each offer is priced by asking the model for the risk after the change. This is a pattern in past customers, not proof that the offer causes them to stay.

**Company trends.** The dataset has no dates, so "by when they joined" compares today's older and newer customers and leaves out people who already left. It is not a history of the company. "Month by month" is a real history: totals are saved each time you upload your own list, in upload order.

**Control group.** Tick "Check if the offers really work" in the campaign planner. One in five of the chosen customers is left out at random and can't be approved while the test runs. The first later list that holds at least half of these customers settles it: anyone in the list stayed, anyone missing left. Customers keep the group they were given, even if nobody reached them. The Results page shows the difference with a 95% range (Newcombe's method for two proportions). It needs customer IDs and a plan of at least 10. Small campaigns usually say "Not sure yet", so run several.

**Campaign planner.** Each offer has an expected value: the income kept because the risk falls, minus the cost of the offer, times the share of customers who say yes, minus the cost of the call. Choosing the best customers under a call limit and a budget is a knapsack problem. The planner puts a price on the budget and searches for the price at which the best customers just fit (Lagrangian relaxation), then fills any budget left. Tests compare it with trying every possible choice on small cases.

**Fairness check.** The model does not use gender, age or family details, but results can still differ. On the held-back customers, 40% of people aged 65 and over who stayed were flagged by mistake, against 20% of younger people. Older customers in this dataset also leave more often (44% against 23%). A mistake here means an extra call or offer, not a refusal.

**Limits.** The data is one public sample with bills in US dollars. A company should train on its own customers (Settings, Training) before relying on the results.

## The database

One SQLite file, `data/telcopulse.db`. It is created on the first start, and databases from older versions are upgraded on start. SQLite needs no setup and suits one server and a small team. For several servers at once, move `src/store.py` to PostgreSQL.

```mermaid
erDiagram
  batches ||--o{ customers : "current list"
  batches ||--|| batch_stats : "totals, kept"
  batches ||--o| service_stats : "service totals, kept"
  batches ||--o{ scores : "risk in the last two lists"
  offers ||--o{ offer_events : "calls and notes"
  experiments ||--o{ experiment_members : "called or left out"
  users ||--o{ sessions : "signed in"
  customers { text customer_id  real prob  text level  json reasons  json offers }
  offers { text customer_id  text status  int attempts  text call_back_on  text left_reason }
  offer_events { text kind  text note  text created_by  text created_at }
```

`customer_id` links customers, scores and offers. It is not a foreign key, because offers stay after a customer drops off the newest list. `api_keys` and `settings` stand alone.

**Back up and restore.** Settings, Data downloads a full copy while the app is running. To restore, stop the app and replace `data/telcopulse.db` with the copy.

**Erase a customer.** Settings, Data removes one person's details, risk, offers and notes for good. Backups you made earlier still contain them.

## Commands

```bash
python -m src.train                       # train again and rebuild the sample file
python -m src.benchmark                   # compare the algorithms only
python -m src.drift --data list.csv       # compare a file with the training customers
python -m src.retrain --data labelled.csv # train on new data, keep it only if better
pytest tests/                             # 153 tests, using a temporary database
mlflow ui --backend-store-uri sqlite:///mlflow.db
```

MLflow records settings and results. The model itself is `churn_model.pkl`. It only loads with the scikit-learn version in `requirements.txt`, so train again if you change that version.

## For other systems

Create a key in Settings, Connect a system. Then:

```bash
curl -X POST http://localhost:8000/predict -H "X-API-Key: YOUR_KEY" -H "Content-Type: application/json" \
  -d '{"tenure": 3, "MonthlyCharges": 85, "Contract": "Month-to-month", "InternetService": "Fiber optic"}'
```

| Endpoint | Does |
| :--- | :--- |
| `POST /predict` | Scores one customer |
| `POST /predict/bulk` | Scores a file and returns every row. Saves nothing |
| `POST /api/what-if` | Estimates the risk after a change of plan |
| `GET /api/offers` | Lists approved offers |

Full details are at `/docs`.

## Public demo

`TELCOPULSE_DEMO=on` opens the app without a login and gives every visitor a private copy of the sample data. Uploads, training and settings are off. Up to 60 visitor copies are kept, and they are cleared when the server restarts.

`render.yaml` sets this up on [Render](https://render.com): choose New, Blueprint, and pick this repository. On the free plan the app sleeps after 15 minutes without visitors, and the next visit takes a minute or more to load.

Do not use demo mode with real customers.

## Putting it online

```bash
docker build -t telcopulse .
docker run -p 8000:8000 -v telcopulse-data:/app/store -e TELCOPULSE_LOGIN=on -e TELCOPULSE_DB=/app/store/telcopulse.db \
  -e TELCOPULSE_ADMIN_USER=... -e TELCOPULSE_ADMIN_PASSWORD=... telcopulse
```

- Use HTTPS. Customer names and phone numbers are stored in the database file.
- Keep `TELCOPULSE_DB` on a permanent disk, or accounts and offers are lost when the server restarts.
- A model retrained inside the container is lost when the container is replaced. Commit the new `churn_model.pkl` to keep it.

## Code map

| File | Job |
| :--- | :--- |
| `src/app.py` | Web pages and API |
| `src/ingest.py` | Reads and checks customer files |
| `src/service.py` | Scores customers |
| `src/explain.py` | SHAP reasons |
| `src/prescriptive.py` | Offers and savings estimate |
| `src/pipeline.py`, `train.py`, `benchmark.py`, `retrain.py` | Building the model |
| `src/planner.py` | Chooses who to call within the limits |
| `src/calls.py` | Call queue, history and offer results |
| `src/static/trends.js` | Company trends page and the moving flow |
| `src/static/space.js` | The 3D customer map: projection, drawing, dragging and picking |
| `src/static/network.js` | The opening scene: a cell tower linked to every customer group, built with Three.js |
| `src/static/intro.js` | The opening film: camera path, slow automatic scroll, captions and the move into the dashboard |
| `src/static/board.js` | The stack of customers to call and the reason bars |
| `src/static/solid.js` | The 3D skyline and ring graphs, and the message to copy for a customer |
| `src/static/three.js` | The parts of Three.js (MIT) that the scene uses |
| `src/experiment.py` | Control group: random split, outcome and confidence range |
| `src/insights.py` | Numbers behind the dashboard graphs |
| `src/drift.py` | Compares new customers with the training customers (PSI and KS test) |
| `src/demo.py` | Public demo: a private copy of the sample data for each visitor |
| `src/auth.py`, `src/store.py` | Sign-in and database |
| `src/templates`, `src/static` | The interface |

