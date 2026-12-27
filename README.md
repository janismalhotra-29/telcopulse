# TelcoPulse: customer churn prediction and retention

[![Tests](https://github.com/janismalhotra-29/telcopulse/actions/workflows/main.yml/badge.svg)](https://github.com/janismalhotra-29/telcopulse/actions/workflows/main.yml)
![Python 3.13](https://img.shields.io/badge/Python-3.13-3776AB)
![FastAPI](https://img.shields.io/badge/FastAPI-009688)
![LightGBM](https://img.shields.io/badge/LightGBM-7a1f35)
![Docker](https://img.shields.io/badge/Docker-2496ED)

**A machine learning web app that finds telecom customers who are about to leave, explains why, and helps the team keep them.**

### [Try the live demo](https://telcopulse-85m7.onrender.com)

No login needed. The first load can take about a minute, because the free server sleeps when nobody is using it.

![Tour of TelcoPulse: opening film, dashboard one question at a time, call queue, prediction, campaign planner and model performance](docs/images/tour.gif)

Most churn projects stop at a prediction. TelcoPulse goes on to the decision: which customers to call within a budget, what to offer each one, what to say, and whether it worked.

## Results

Measured once on 1,409 customers from a public IBM sample dataset that the model never saw in training.

| ROC-AUC | Leavers caught (recall) | Precision | Left in the high-risk group | Left in the low-risk group |
| :---: | :---: | :---: | :---: | :---: |
| **0.842** | **74.3%** | 54.8% | 65% | 11% |

### Tested on a real operator too

IBM's sample describes a fictional company, so the same recipe was repeated on 3,150 customers of a real Iranian operator, with no new tuning.

| Leavers reached when the team can call 1 customer in 5 | TelcoPulse | Simple rule | Random |
| :--- | :---: | :---: | :---: |
| Real operator (2,850 customers after removing copies) | **72%** | 73% | 20% |
| IBM sample (1,409 unseen customers) | **51%** | 45% | 20% |

- **The strict score is the one reported.** An ordinary split gives a ROC-AUC of 0.98 on the real operator, but many of its rows are nearly identical. With similar customers kept in the same fold it is **0.90**.
- **The model does not beat a good rule everywhere.** On the real operator, calling people who complained first works about as well.

Run it again with `python -m src.proof`. The app shows it under "Does it work?".

## What it does

- **Shows company trends**: which services customers use, how each one is doing, and how that changes with every list.
- **Predicts** the chance of leaving for a whole customer list, or one customer at a time through an API.
- **Explains** every prediction in plain sentences, using SHAP values.
- **Recommends** an offer by asking the model how each change of plan would move the risk.
- **Plans a campaign.** It picks the customers worth the most under a call limit and a budget, which is a knapsack problem solved with Lagrangian relaxation.
- **Runs the calls** from a queue with a script, notes, call-back days and undo, then reports which offers worked.
- **Tests whether the offers work.** It can leave out one in five customers at random as a control group, then compares who stayed in each group, with a 95% confidence range.
- **Watches itself.** It checks new data for drift, compares a retrained model with the current one, and only replaces it if the new one is better.

![Company trends. Streams of customers flow from contract to internet service to risk](docs/images/trends.png)

*Company trends. Each moving stream is one mix of contract and internet service, coloured by risk.*

![3D map of customers. New customers with big bills form a red peak](docs/images/3d-view.png)

*Every ball is a customer. The map turns by itself, and clicking a ball opens that customer. It is drawn on a plain canvas, without a 3D library. The opening film and the tower scene are modelled in code with Three.js: each building stands for a fixed number of customers, and its height and colour come from the model.*

| Call queue | Model performance |
| :---: | :---: |
| ![Call queue with reasons, offer and call result](docs/images/call-queue.png) | ![Model performance page](docs/images/model.png) |

## How it works

```mermaid
flowchart LR
  A[Customer list<br>CSV or Excel] --> B[Check and clean]
  B --> C[LightGBM model]
  C --> D[SHAP reasons]
  C --> E[Offer pricing]
  D & E --> F[(SQLite)]
  F --> G[Dashboard and<br>campaign planner]
  G --> H[Call queue]
  H --> I[Results by offer]
  B --> J[Drift check]
  K[Labelled data] --> L[Retrain and compare] -->|only if better| C
  L --> M[(MLflow)]
```

| Layer | Tools |
| :--- | :--- |
| Model | LightGBM, scikit-learn, XGBoost, SHAP, MLflow |
| Backend | Python, FastAPI, SQLite, pandas |
| Interface | HTML, CSS, JavaScript, Chart.js |
| Quality and delivery | pytest (160 tests), GitHub Actions, Docker |

## Engineering decisions

- **An honest test.** Models and cut-offs were chosen with 5-fold cross-validation on 5,634 customers. The other 1,409 were used once, at the end.
- **A model that makes sense.** Monotonic constraints stop it from saying that a higher bill lowers the risk.
- **No credit for luck.** A campaign only counts as working when the confidence range is above zero. A test simulates 2,000 campaigns with a useless offer to check that false successes stay rare.
- **Fairness checked, not assumed.** Gender, age and family details are not inputs. Even so, 40% of people aged 65 and over who stayed were flagged by mistake, against 20% of younger people. The app shows this.
- **Safe by default.** Hashed passwords, roles, hashed API keys, a strict content security policy, and protection against formulas hidden in exported files.
- **Customer data can be controlled.** Admins can download a full backup or erase one person completely.
- **Two people can share one queue.** The server refuses a second result for the same call.

## Run it

You need Python 3.13. On Windows, double-click `start.bat`. On any system:

```bash
git clone https://github.com/janismalhotra-29/telcopulse.git
cd telcopulse
python -m venv venv
venv\Scripts\activate          # Mac or Linux: source venv/bin/activate
pip install -r requirements.txt
uvicorn src.app:app --port 8000
```

Open http://localhost:8000. It starts with sample customers and no login. To try your own upload, use the ready-made [test files](test_files/README.md). Run the tests with `pytest tests/`.

The [guide](docs/GUIDE.md) covers the file format, API, training, hosting and code map.

## Limits

The data is the public [IBM Telco Customer Churn](https://github.com/IBM/telco-customer-churn-on-icp4d) dataset: 7,043 customers and no dates. IBM made it as a sample about a fictional company, so results on real customers will differ. The second test uses [Iranian Churn](https://doi.org/10.24432/C5JW3Z) from the UCI Machine Learning Repository, CC BY 4.0. Offer effects are patterns in past customers, not proof that an offer makes someone stay. A company should train on its own customers and use the control group before trusting an offer.

## Project information

- **Institution:** SRM University, Delhi-NCR, Sonepat, Haryana
- **Department:** Computer Science & Engineering
- **Program:** B.Tech in Computer Science and Engineering (Data Science and Artificial Intelligence)
- **Course:** 21CS4114, Live Project Report, 5th Semester (Dec 2026)
- **Authors:** Sakshi (11024210003), Janis (11024210060)
- **Supervisor and Project Coordinator:** Dr. Yogesh Bansal
- **Program Coordinator:** Dr. Dilshad Ansari
- **Head of Department:** Dr. Rama Kant

The font is Plus Jakarta Sans (SIL Open Font License) the graphs use Chart.js (MIT), and the opening scene uses Three.js (MIT). All are included in `src/static`, so the app works without internet access.
