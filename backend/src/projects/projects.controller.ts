import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  Body,
  Query,
  UploadedFile,
  UseInterceptors,
  Res,
  Sse,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ProjectsService } from "./projects.service";
import { PipelineService } from "../pipeline/pipeline.service";
import { RendererService } from "../renderer/renderer.service";
import * as fs from "fs";
import * as path from "path";
import { Response } from "express";
import { Observable, Subject, map } from "rxjs";

@Controller("projects")
export class ProjectsController {
  private progressSubjects = new Map<string, Subject<any>>();

  constructor(
    private projects: ProjectsService,
    private pipeline: PipelineService,
    private renderer: RendererService,
  ) {}

  @Post()
  async create(@Body() body: { name: string }) {
    return this.projects.create(body.name);
  }

  @Get()
  async findAll() {
    return this.projects.findAll();
  }

  @Get(":id")
  async findOne(@Param("id") id: string) {
    const project = await this.projects.findOne(id);
    const timeline = await this.projects.getTimeline(id);
    return { ...project, timeline };
  }

  @Get(":id/versions")
  async getVersions(@Param("id") id: string) {
    return this.projects.getVersions(id);
  }

  @Get(":id/timeline")
  async getTimeline(@Param("id") id: string, @Query("version") version?: string) {
    return this.projects.getTimeline(id, version ? parseInt(version) : undefined);
  }

  @Put(":id/timeline")
  async saveTimeline(@Param("id") id: string, @Body() body: any) {
    return this.projects.saveTimeline(id, body);
  }

  @Post(":id/upload")
  @UseInterceptors(FileInterceptor("audio"))
  async upload(@Param("id") id: string, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new Error("No file uploaded");
    const uploadDir = this.projects.getUploadDir(id);
    fs.mkdirSync(uploadDir, { recursive: true });
    const ext = path.extname(file.originalname) || ".mp3";
    const dest = path.join(uploadDir, `audio${ext}`);
    fs.writeFileSync(dest, file.buffer);
    await this.projects.update(id, { audioPath: dest });
    return { success: true, path: dest };
  }

  @Post(":id/generate")
  async generate(@Param("id") id: string) {
    // Run pipeline in background
    this.pipeline
      .run(id, (progress) => {
        const subject = this.progressSubjects.get(id);
        if (subject) subject.next(progress);
      })
      .catch(console.error);
    return { started: true };
  }

  @Post(":id/render")
  async render(@Param("id") id: string, @Body() body: { resolution?: string }) {
    this.renderer
      .renderFull(id, body.resolution || "1920x1080", (progress) => {
        const subject = this.progressSubjects.get(id);
        if (subject) subject.next({ type: "render", progress });
      })
      .then(() => {
        const subject = this.progressSubjects.get(id);
        if (subject) subject.next({ type: "render-done" });
      })
      .catch((err) => {
        const subject = this.progressSubjects.get(id);
        if (subject) subject.next({ type: "render-error", error: (err as Error).message });
      });
    return { started: true };
  }

  @Post(":id/render-segment")
  async renderSegment(@Param("id") id: string, @Body() body: { segmentId: string }) {
    this.renderer
      .renderSegment(id, body.segmentId, (progress) => {
        const subject = this.progressSubjects.get(id);
        if (subject) subject.next({ type: "segment-render", segmentId: body.segmentId, progress });
      })
      .catch(console.error);
    return { started: true };
  }

  @Get(":id/preview")
  async getPreview(@Param("id") id: string, @Res() res: Response) {
    const renderDir = path.join(process.cwd(), "uploads", id);
    if (!fs.existsSync(renderDir)) return res.status(404).json({ error: "No render found" });
    const files = fs.readdirSync(renderDir).filter((f) => f.endsWith(".mp4"));
    if (files.length === 0) return res.status(404).json({ error: "No render found" });
    const latest = files.sort().pop()!;
    res.sendFile(path.join(renderDir, latest));
  }

  @Get(":id/download")
  async download(@Param("id") id: string, @Res() res: Response) {
    const renderDir = path.join(process.cwd(), "uploads", id);
    if (!fs.existsSync(renderDir)) return res.status(404).json({ error: "No export found" });
    const files = fs.readdirSync(renderDir).filter((f) => f.startsWith("output_") && f.endsWith(".mp4"));
    if (files.length === 0) return res.status(404).json({ error: "No export found" });
    const latest = files.sort().pop()!;
    res.download(path.join(renderDir, latest));
  }

  @Sse(":id/progress")
  progress(@Param("id") id: string): Observable<MessageEvent> {
    const subject = new Subject<any>();
    this.progressSubjects.set(id, subject);
    return subject.asObservable().pipe(map((data) => ({ data: JSON.stringify(data) }) as any));
  }

  @Get(":id/agent-logs")
  async getAgentLogs(@Param("id") id: string) {
    return this.projects.getAgentLogs(id);
  }
}
