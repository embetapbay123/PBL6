import type {Page} from '@playwright/test';

/** The dock on desktop, the bottom bar on a phone. */
export const chatOpener=(page:Page)=>page.getByRole('button',{name:/^(Mở chat|Mở cửa sổ Chat)$/}).first();
export const chatDialog=(page:Page)=>page.getByRole('dialog',{name:'Trung tâm chat',exact:true});
export async function openChat(page:Page,tab?:'Shop'|'Trợ lý AI'){
 await chatOpener(page).click();
 if(tab)await chatDialog(page).getByRole('tab',{name:tab,exact:true}).click();
}
