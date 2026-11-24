import { config } from "@rag/shared/config";
import { app } from "./app";

app.listen(config.PORT, () => {
  console.log(`API berjalan di http://localhost:${config.PORT}  (Swagger: /docs)`);
});
