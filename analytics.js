/* Optional analytics; no provider requests until explicit opt-in. Never send form values. */
(() => {
  const config=window.SITE||{};
  const hasGA=/^G-[A-Z0-9]+$/.test(config.ga4||'');
  const hasMeta=/^\d+$/.test(config.pixel||'');
  const allowed=new Set(['view_tour','select_tour','search_tour','click_telegram','click_phone','generate_lead']);
  const keys=new Set(['tour_id','lead_id','language','dest','from','adults','kids','place']);
  let consent=false,loaded=false;
  function load(){
    if(loaded)return;loaded=true;
    const cleanURL=location.origin+location.pathname;
    const ref=document.referrer?new URL(document.referrer).origin:'';
    if(hasGA){window.dataLayer=window.dataLayer||[];window.gtag=function(){dataLayer.push(arguments)};
      gtag('consent','default',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
      gtag('js',new Date());gtag('config',config.ga4,{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:cleanURL,page_referrer:ref});
      gtag('event','page_view',{page_location:cleanURL,page_referrer:ref,page_title:document.title});
      const script=document.createElement('script');script.async=true;script.src='https://www.googletagmanager.com/gtag/js?id='+config.ga4;document.head.appendChild(script);}
    if(hasMeta){const q=window.fbq=function(){q.callMethod?q.callMethod.apply(q,arguments):q.queue.push(arguments)};q.queue=[];q.loaded=true;q.version='2.0';
      q('init',config.pixel);q('track','PageView',{page_path:location.pathname});
      const script=document.createElement('script');script.async=true;script.src='https://connect.facebook.net/en_US/fbevents.js';document.head.appendChild(script);}
  }
  window.track=(name,params={})=>{
    if(!consent||!allowed.has(name))return;
    const safe={};for(const [key,value]of Object.entries(params)){if(keys.has(key)&&/^[A-Za-z0-9_ .:/-]{1,80}$/.test(String(value)))safe[key]=String(value);}
    if(window.gtag)gtag('event',name,safe);
    if(window.fbq)fbq('track',({view_tour:'ViewContent',select_tour:'ViewContent',search_tour:'Search',click_telegram:'Contact',click_phone:'Contact',generate_lead:'Lead'})[name],safe);
  };
  window.IKLIMA_ANALYTICS={setConsent(value){consent=value===true;if(consent){if(loaded){if(window.gtag)gtag('consent','update',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});if(window.fbq)fbq('consent','grant');}else load();}else{if(window.gtag)gtag('consent','update',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});if(window.fbq)fbq('consent','revoke');}}};
  // IDs are intentionally empty. Before activation provide an approved opt-in UI
  // calling setConsent(true/false), and review provider automatic URL collection.
})();
