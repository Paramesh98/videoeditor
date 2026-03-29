import { Module, forwardRef } from "@nestjs/common";
import { ProjectsController } from "./projects.controller";
import { ProjectsService } from "./projects.service";
import { PipelineModule } from "../pipeline/pipeline.module";
import { RendererModule } from "../renderer/renderer.module";

@Module({
  imports: [forwardRef(() => PipelineModule), forwardRef(() => RendererModule)],
  controllers: [ProjectsController],
  providers: [ProjectsService],
  exports: [ProjectsService],
})
export class ProjectsModule {}
