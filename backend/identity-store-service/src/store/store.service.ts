import { ApiError } from '../../../shared/src/errors';
import { normalizePhone } from '../../../shared/src/vietnam-address';
import { StoreRepository } from './store.repository';
import { UpdateOwnStoreBodyDto } from '../../../shared/src/dtos.generated';

export class StoreService {
  constructor(private readonly repository = new StoreRepository()) {}
  getPublicStore(id:string){return this.repository.getPublicStore(id);}

  getOwnStore(userId: string) {
    return this.repository.getOwnStore(userId);
  }

  updateOwnStore(userId: string, input: UpdateOwnStoreBodyDto, correlationId: string) {
    return this.repository.updateOwnStore(userId, input, correlationId);
  }

  submitStoreApplication(userId: string, input: { proposed_name: string; contact: string }, correlationId: string) {
    const proposed_name = input.proposed_name.trim(), contact = input.contact.trim();
    if(proposed_name.length < 2) throw new ApiError(422,'VALIDATION_FAILED','Tên gian hàng cần ít nhất 2 ký tự.');
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) normalizePhone(contact);
    return this.repository.submitStoreApplication(userId, {proposed_name,contact}, correlationId);
  }

  listOwnStoreApplications(userId: string, page: number, size: number) {
    return this.repository.listStoreApplications(userId, page, size);
  }

  listStoreApplications(page: number, size: number,status?:string,q?:string) {
    return this.repository.listStoreApplications(null, page, size,status,q);
  }

  reviewStoreApplication(id: string, input: { status: 'APPROVED' | 'REJECTED'; decision_reason?: string; expected_version: number }, adminUserId: string, correlationId: string) {
    return this.repository.reviewStoreApplication(id, input, adminUserId, correlationId);
  }

  listActiveStoreIds(query:{size?:number;after?:string}={}) {
    return this.repository.listActiveStoreIds(query);
  }
}
