import { Module } from '@nestjs/common';
import { AreasModule } from '../areas/areas.module';
import { HabitLogsModule } from '../habit-logs/habit-logs.module';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';

@Module({
  imports: [HabitLogsModule, AreasModule],
  controllers: [TasksController],
  providers: [TasksService],
  exports: [TasksService],
})
export class TasksModule {}
