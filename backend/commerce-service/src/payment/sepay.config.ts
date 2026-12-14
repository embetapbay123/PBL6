import {ApiError} from '../../../shared/src/errors';

export function sepayConfiguration(env:NodeJS.ProcessEnv=process.env) {
  const account=env.SEPAY_TEST_ACCOUNT,bank=env.SEPAY_TEST_BANK,secret=env.SEPAY_WEBHOOK_SECRET;
  if(env.PAYMENT_PROVIDER_MODE!=='sepay_test'||!account||!/^[a-zA-Z0-9]{1,19}$/.test(account)||!bank||!/^[a-zA-Z0-9]{1,30}$/.test(bank)||!secret?.trim())
    throw new ApiError(503,'PROVIDER_NOT_CONFIGURED','Chuyển khoản chưa khả dụng. Vui lòng thử lại sau.');
  return {account,bank,secret};
}
