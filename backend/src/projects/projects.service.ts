import { Injectable } from '@nestjs/common';
import { PrismaService } from '../storage/prisma.service';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class ProjectsService {
  constructor(private prisma: PrismaService) {}

  async create(name: string) {
    const project = await this.prisma.project.create({ data: { name, audioPath: '' } });
    const dir = path.join(process.cwd(), 'uploads', project.id);
    fs.mkdirSync(path.join(dir, 'clips'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'segments'), { recursive: true });
    return project;
  }

  async findAll() {
    return this.prisma.project.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async findOne(id: string) {
    return this.prisma.project.findUnique({ where: { id } });
  }

  async update(id: string, data: any) {
    return this.prisma.project.update({ where: { id }, data });
  }

  async saveTimeline(projectId: string, json: any) {
    const version = json.version || 1;
    // Save version
    await this.prisma.timelineVersion.upsert({
      where: { projectId_version: { projectId, version } },
      update: { json: JSON.stringify(json) },
      create: { projectId, version, json: JSON.stringify(json) },
    });
    // Update project
    await this.prisma.project.update({
      where: { id: projectId },
      data: { status: 'ready', updatedAt: new Date() },
    });
    return json;
  }

  async getTimeline(projectId: string, version?: number) {
    if (version) {
      const v = await this.prisma.timelineVersion.findUnique({
        where: { projectId_version: { projectId, version } },
      });
      return v ? JSON.parse(v.json) : null;
    }
    const latest = await this.prisma.timelineVersion.findFirst({
      where: { projectId },
      orderBy: { version: 'desc' },
    });
    return latest ? JSON.parse(latest.json) : null;
  }

  async getVersions(projectId: string) {
    return this.prisma.timelineVersion.findMany({
      where: { projectId },
      orderBy: { version: 'desc' },
      select: { version: true, createdAt: true },
    });
  }

  async saveAgentLog(projectId: string, role: string, content: string, toolCalls?: any) {
    return this.prisma.agentLog.create({
      data: { projectId, role, content, toolCalls: toolCalls ? JSON.stringify(toolCalls) : null },
    });
  }

  async getAgentLogs(projectId: string) {
    return this.prisma.agentLog.findMany({
      where: { projectId },
      orderBy: { createdAt: 'asc' },
    });
  }

  getUploadDir(projectId: string) {
    return path.join(process.cwd(), 'uploads', projectId);
  }
}
