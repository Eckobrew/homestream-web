import { test, expect } from '@playwright/test';

test('Trakt integration is configurable and YouTube can be hidden without affecting recommendations', async ({page}) => {
  let youtubeEnabled = true;
  const saves: Array<Record<string,unknown>> = [];
  await page.route('**/api/**',route=>route.fulfill({json:{}}));
  await page.route('**/api/v1/auth',route=>route.fulfill({json:{canManageIntegrations:true,isLocalOrTailscale:true,isAuthenticated:true}}));
  await page.route('**/api/v1/profiles**',route=>route.fulfill({json:{profiles:[{id:'viewer',name:'Viewer',isAdministrator:true}],activeProfileId:'viewer'}}));
  await page.route('**/api/v1/config',route=>route.fulfill({json:{isConfigured:true,isSetupNeeded:false,youtubeEnabled}}));
  await page.route('**/api/v1/home**',route=>route.fulfill({json:{sections:[{id:'recommended-for-you',title:'Recommended for You',items:[{id:'tmdb-movie-1',tmdbId:1,title:'A movie',type:'Movie',genres:['Drama'],overview:'',posterUrl:'/demo-poster.svg',backdropUrl:'',source:'tmdb',status:'not_requested'}]}]}}));
  await page.route('**/api/v1/integrations',async route=>{
    if(route.request().method()==='POST') {
      const payload=route.request().postDataJSON();saves.push(payload);
      if(payload.integration==='youtube')youtubeEnabled=payload.enabled;
      return route.fulfill({json:{success:true}});
    }
    return route.fulfill({json:{integrations:[{id:'trakt',name:'Trakt Recommendations',url:'https://api.trakt.tv',configured:true,credentialSet:true,enabled:true}],features:{youtubeEnabled},downloadsPath:'/downloads'}});
  });
  await page.goto('/admin?section=modules',{waitUntil:'domcontentloaded'});
  const trakt = page.locator('form').filter({has:page.getByRole('heading',{name:'Trakt Recommendations'})});
  await expect(trakt.getByLabel('Client ID',{exact:true})).toBeVisible();
  await expect(trakt.getByLabel('Server URL',{exact:true})).toHaveCount(0);
  await trakt.getByLabel('Use Trakt suggestions').uncheck();
  await trakt.getByRole('button',{name:'Save integration',exact:true}).click();
  await expect.poll(()=>saves.some(save=>save.integration==='trakt'&&save.enabled===false&&save.secret==='')).toBeTruthy();
  await page.getByLabel('YouTube section',{exact:true}).uncheck();
  await expect.poll(()=>saves.some(save=>save.integration==='youtube'&&save.enabled===false)).toBeTruthy();
  await page.getByRole('button',{name:'Open Library Sidebar',exact:true}).click();
  await expect(page.getByRole('button',{name:/YouTube Search/})).toHaveCount(0);
  await expect(page.locator('aside').getByText('YouTube',{exact:true})).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Recommended for You',exact:true})).toBeVisible();
});
