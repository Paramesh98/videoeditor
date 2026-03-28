import { Controller, Post, Param, Body } from '@nestjs/common';
import { AgentService } from './agent.service';

@Controller('projects/:id/agent')
export class AgentController {
  constructor(private agent: AgentService) {}

  @Post()
  async chat(@Param('id') id: string, @Body() body: { message: string }) {
    return this.agent.processMessage(id, body.message);
  }
}
