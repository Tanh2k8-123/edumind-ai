import { Global, Module } from '@nestjs/common';
import { InputGuardService } from './input-guard.service';
import { OutputGuardService } from './output-guard.service';

@Global()
@Module({
  providers: [InputGuardService, OutputGuardService],
  exports: [InputGuardService, OutputGuardService],
})
export class GuardrailsModule {}
