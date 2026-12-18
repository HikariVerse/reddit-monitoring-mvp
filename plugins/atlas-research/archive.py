from common import *
import random
revision=os.environ.get('ATLAS_REVISION','offline')
def fetch(plans):
    return rpc('candidates',plans=plans)
