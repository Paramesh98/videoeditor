import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ProjectsModule } from './projects/projects.module';
import { PipelineModule } from './pipeline/pipeline.module';
import { AgentModule } from './agent/agent.module';
import { RendererModule } from './renderer/renderer.module';
import { StorageModule } from './storage/storage.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    StorageModule,
    ProjectsModule,
    PipelineModule,
    AgentModule,
    RendererModule,
  ],
})
export class AppModule {}
