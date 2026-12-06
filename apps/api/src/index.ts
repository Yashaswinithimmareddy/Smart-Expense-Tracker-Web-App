import app from "./server";
import { startWorker } from "./worker";

const PORT = Number(process.env.PORT || 3001);

app.listen(PORT, () => {
  console.log(`Smart Expense Tracker API listening on http://localhost:${PORT}`);
  startWorker();
});
