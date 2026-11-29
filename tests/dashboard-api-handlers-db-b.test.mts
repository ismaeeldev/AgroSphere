// Half B of the dashboard handler suite (see dashboard-api-handlers-db.test.mts).
process.env.R12I_GROUP = "B";
await import("./dashboard-api-handlers-db.test.mts");
