import { Module, forwardRef } from "@nestjs/common";
import { RendererService } from "./renderer.service";
import { ProjectsModule } from "../projects/projects.module";

@Module({
  imports: [forwardRef(() => ProjectsModule)],
  providers: [RendererService],
  exports: [RendererService],
})
export class RendererModule {}
