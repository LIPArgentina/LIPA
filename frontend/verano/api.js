window.veranoApi = async (action,resource='') => {
  const base=window.APP_CONFIG.API_BASE_URL.replace(/\/$/,'');
  const response=await fetch(base+'/api/verano'+resource,{
    method:action?'POST':'GET',cache:'no-store',credentials:'include',
    ...(action?{headers:{'Content-Type':'application/json'},body:JSON.stringify(action)}:{})
  });
  const data=await response.json();
  if(data.mustChangePassword){
    if(window.veranoPassword)window.veranoPassword(true);
    else location.replace('./inscripciones.html');
  }
  if(!response.ok) throw new Error(data.error || data.msg || 'No se pudo cargar el torneo.');
  return data;
};
