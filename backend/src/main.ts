import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import * as path from "path";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableCors({ origin: "*" });
  app.setGlobalPrefix("api");

  // Serve uploaded files (clips, audio, rendered videos) at /uploads/
  app.useStaticAssets(path.join(process.cwd(), "uploads"), { prefix: "/uploads/" });

  await app.listen(3001);
  console.log("Backend running on http://localhost:3001");
}
bootstrap();
