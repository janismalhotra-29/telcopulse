# Test files

Use these to try every part of TelcoPulse. Upload them with **Upload customers**, in this order. The names are made up, and the phone numbers start with 0 so they can't reach anyone.

| # | File | What to do | What you should see |
| :---: | :--- | :--- | :--- |
| 1 | `1_january_customers.csv` | Upload it | 600 customers: 139 high, 80 medium and 381 low risk |
| 2 | `2_february_customers.csv` | Upload it, then open **More detail** on the dashboard | 620 customers. "Since your last list" shows 13 newly at risk, 31 now low risk, 40 no longer listed and 60 new |
| 3 | `3_messy_rows.csv` | Upload it | 15 of 20 rows are ready, and the app says why 5 were left out |
| 4 | `4_different_column_names.csv` | Upload it and match the columns: Stay is months, Rental is the bill, Scheme is the contract, Line is the internet | 20 customers |
| 5 | `5_excel_customers.xlsx` | Upload it | 50 customers from an Excel file |
| 6 | `6_wrong_file.csv` | Upload it | The app asks which column is which and does not guess. Nothing is saved |
| 7 | `7_training_file.csv` | Settings, Training, Choose a training file | A new model is trained on 1,500 customers. The current one should stay, because it scores better |

**Company trends:** upload files 1 and 2, then the four files in `more_months` from March to June. Open **Company trends** and scroll to "Month by month" to see six months. June has 741 customers, 226 of them at risk. These changes are made up too.

**Control group:** upload file 1, open **Campaign planner**, move the calls slider to 200, tick **Check if the offers really work** and approve. Then upload file 2 and open **Results**. The groups are random, so your numbers will differ from other people's. The usual answer is "Not sure yet", because nobody was really called.

To try the calls, upload file 2 again, approve a few offers on the dashboard and open **Call queue**.

File 7 also adds a line to `data/training_history.json` and a run to `mlflow.db`. To undo that: `git checkout data/training_history.json mlflow.db`.

The customers come from the public IBM Telco dataset. The changes between January and February were made up for testing, so they are not a real trend.
